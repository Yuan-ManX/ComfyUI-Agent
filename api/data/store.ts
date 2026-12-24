import { DatabaseSync } from "node:sqlite"
import { mkdirSync } from "node:fs"
import { dirname } from "node:path"
import type { Graph, Job, Line, Origin, Session, Summary, Version } from "../../shared/types.ts"
import { Problem } from "../errors.ts"

export class Store {
  db: DatabaseSync
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(path)
    this.db.exec(`
   PRAGMA foreign_keys=ON;
   PRAGMA journal_mode=WAL;
   PRAGMA busy_timeout=3000;
   CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,title TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 0,updated INTEGER NOT NULL);
   CREATE TABLE IF NOT EXISTS versions (
    session TEXT REFERENCES sessions ON DELETE CASCADE,revision INTEGER,created INTEGER NOT NULL,
    label TEXT NOT NULL,graph TEXT NOT NULL,PRIMARY KEY(session,revision));
   CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,session TEXT REFERENCES sessions ON DELETE CASCADE,
    role TEXT CHECK(role IN ('user','assistant')), text TEXT NOT NULL,tools TEXT NOT NULL,created INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS messages_by_chat ON messages(session,id);
   CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY, session TEXT,revision INTEGER, created INTEGER NOT NULL,status TEXT NOT NULL,
    error TEXT NOT NULL DEFAULT '',assets TEXT NOT NULL DEFAULT '[]',targets TEXT,
    FOREIGN KEY(session,revision) REFERENCES versions(session,revision) ON DELETE CASCADE);
   CREATE TABLE IF NOT EXISTS origins (
    session TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,
    jobId TEXT NOT NULL REFERENCES jobs ON DELETE CASCADE,
    asset INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS jobs_status ON jobs(status);
   `)
    // Existing local databases predate output selection. NULL keeps full-run semantics.
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('jobs') WHERE name='targets'").get())
      this.db.exec("ALTER TABLE jobs ADD COLUMN targets TEXT")
    if (Number(this.db.prepare("PRAGMA user_version").get()?.user_version) < 2)
      this.db.exec("PRAGMA user_version=2")
  }
  list() {
    return this.db.prepare("SELECT * FROM sessions ORDER BY updated DESC,rowid DESC").all() as Summary[]
  }
  create() {
    const id = crypto.randomUUID()
    this.db.prepare("INSERT INTO sessions(id,title,updated) VALUES(?,?,?)").run(id, "新对话", Date.now())
    return this.get(id)
  }
  get(id: string): Session {
    const chat = this.db.prepare("SELECT * FROM sessions WHERE id=?").get(id) as Summary | undefined
    if (!chat) throw new Problem(404, "对话不存在")
    const messages = this.db
      .prepare("SELECT role,text,tools,created FROM messages WHERE session=? ORDER BY id")
      .all(id)
      .map((m) => ({ ...m, tools: JSON.parse(String(m.tools)) }) as Line)
    const origin = this.db
      .prepare("SELECT jobId, asset AS 'index' FROM origins WHERE session=?")
      .get(id) as Origin | undefined
    return {
      ...chat,
      ...(origin ? { origin: { ...origin } } : {}),
      graph: chat.revision ? this.graph(id, chat.revision) : {},
      messages,
    }
  }
  graph(id: string, revision: number): Graph {
    const v = this.db
      .prepare("SELECT graph FROM versions WHERE session=? AND revision=?")
      .get(id, revision)
    if (!v) throw new Problem(404, "工作流版本不存在")
    return JSON.parse(String(v.graph))
  }
  versions(id: string) {
    return this.db
      .prepare("SELECT revision,label,created FROM versions WHERE session=? ORDER BY revision DESC")
      .all(id) as Version[]
  }
  check(id: string, revision: number) {
    const chat = this.get(id)
    if (chat.revision !== revision) throw new Problem(409, "工作流已更新，请重新打开对话后重试")
    return chat
  }
  save(
    id: string,
    revision: number,
    graph: Graph | undefined,
    label: string,
    reply?: { text: string; tools: string[] },
  ) {
    return this.transaction(() => this.write(id, revision, graph, label, reply))
  }

  // Snapshot and first edit are inseparable. Removing the original job only drops its comparison link.
  remix(
    origin: Origin,
    title: string,
    base: Graph,
    edited: Graph,
    label: string,
    reply: { text: string; tools: string[] },
  ) {
    return this.transaction(() => {
      this.job(origin.jobId)
      const id = this.create().id
      this.db
        .prepare("INSERT INTO origins(session,jobId,asset) VALUES(?,?,?)")
        .run(id, origin.jobId, origin.index)
      this.write(id, 0, base, title)
      return this.write(id, 1, edited, label, reply)
    })
  }

  private transaction(write: () => string) {
    this.db.exec("BEGIN IMMEDIATE")
    try {
      const id = write()
      const result = this.get(id)
      this.db.exec("COMMIT")
      return result
    } catch (e) {
      this.db.exec("ROLLBACK")
      throw e
    }
  }
  private write(
    id: string,
    revision: number,
    graph: Graph | undefined,
    label: string,
    reply?: { text: string; tools: string[] },
  ) {
    const current = this.check(id, revision)
    const now = Date.now()
    const next = graph ? revision + 1 : revision
    if (graph)
      this.db
        .prepare("INSERT INTO versions VALUES(?,?,?,?,?)")
        .run(id, next, now, label.slice(0, 80), JSON.stringify(graph))
    if (reply) {
      const insert = this.db.prepare(
        "INSERT INTO messages(session,role,text,tools,created) VALUES(?,?,?,?,?)",
      )
      insert.run(id, "user", label, "[]", now)
      insert.run(id, "assistant", reply.text, JSON.stringify(reply.tools), now)
    }
    const title =
      current.title === "新对话"
        ? Array.from(label.replace(/\s+/g, " ")).slice(0, 26).join("")
        : current.title
    this.db
      .prepare("UPDATE sessions SET revision=?,title=?,updated=? WHERE id=?")
      .run(next, title, now, id)
    return id
  }
  rename(id: string, title: string) {
    this.db.prepare("UPDATE sessions SET title=? WHERE id=?").run(title, id)
    return this.get(id)
  }
  remove(id: string) {
    if (this.pending().some((j) => j.session === id))
      throw new Problem(409, "请先等待任务结束或取消任务")
    this.db.prepare("DELETE FROM sessions WHERE id=?").run(id)
  }
  addJob(id: string, chat: Session, targets?: string[]) {
    this.db
      .prepare(
        "INSERT INTO jobs(id,session,revision,created,status,targets) VALUES(?,?,?,?,'pending',?)",
      )
      .run(id, chat.id, chat.revision, Date.now(), targets ? JSON.stringify(targets) : null)
    return this.job(id)
  }
  private select(where: string, ...args: string[]) {
    return this.db
      .prepare(
        "SELECT jobs.*,sessions.title FROM jobs JOIN sessions ON jobs.session=sessions.id " +
          where +
          " ORDER BY created DESC",
      )
      .all(...args)
      .map(
        (r) =>
          ({
            ...r,
            targets: r.targets ? JSON.parse(String(r.targets)) : undefined,
            assets: JSON.parse(String(r.assets)),
          }) as Job,
      )
  }
  jobs() {
    return this.select("")
  }
  pending() {
    return this.select("WHERE status IN ('pending','running')")
  }
  job(id: string) {
    const j = this.select("WHERE jobs.id=?", id)[0]
    if (!j) throw new Problem(404, "未找到任务")
    return j
  }
  update(id: string, status: Job["status"], error = "", assets: Job["assets"] = []) {
    this.db
      .prepare(
        "UPDATE jobs SET status=?,error=?,assets=? WHERE id=? AND status IN ('pending','running')",
      )
      .run(status, error, JSON.stringify(assets), id)
  }
  close() {
    this.db.close()
  }
}
