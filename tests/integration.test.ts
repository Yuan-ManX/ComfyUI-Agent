import assert from "node:assert/strict"
import { test } from "node:test"
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { Resources } from "../api/services/resources.ts"
import { createServer } from "../api/server.ts"
import { config } from "../api/config.ts"
import { Runtime } from "../comfyui/runtime.ts"

test("本地资源安装、停用与恢复，不覆盖同名文件", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ca-library-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const library = new Resources(dir)
  const inbox = join(dir, "inbox")
  await mkdir(inbox)
  const name = "example.safetensors"
  await writeFile(join(inbox, name), "fixture")
  const kind = "loras"
  await library.move({ name, kind, state: "inbox" })
  assert.equal(await readFile(join(dir, "models", kind, name), "utf8"), "fixture")
  await library.move({ name, kind, state: "installed" })
  assert.equal((await library.list())[0].state, "disabled")
  await library.move({ name, kind, state: "disabled" })
  await writeFile(join(inbox, name), "another")
  await assert.rejects(library.move({ name, kind, state: "inbox" }), /同名/)
  assert.equal(await readFile(join(dir, "models", kind, name), "utf8"), "fixture")
})

test("安装自定义节点后提示重启，并支持停用", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ca-library-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const library = new Resources(root)
  const inbox = join(root, "inbox")
  await mkdir(join(inbox, "demo"), { recursive: true })
  await writeFile(join(inbox, "demo", "__init__.py"), "")
  const plugin = { name: "demo", kind: "custom_nodes", state: "inbox" }
  assert.equal((await library.list()).length, 1)
  assert.equal((await library.move({ ...plugin, confirmCode: true })).restart, true)
  await library.move({ ...plugin, state: "installed" })
  assert.equal((await library.list())[0].state, "disabled")
})

test("原生提交从引擎取回任务快照，重复回执不创建多余版本", async (t) => {
  const { app, comfy, store, jobs } = createServer(config({ DATABASE_PATH: ":memory:" }), false)
  t.after(() => app.close())
  const original = store.create()
  const id = crypto.randomUUID()
  const graph = { "1": { class_type: "EmptyImage", inputs: { width: 256 } } }
  comfy.runtime.phase = "ready"
  t.mock.method(comfy.runtime, "request", async (url: string) =>
    Response.json(
      url.endsWith("/queue")
        ? { queue_running: [], queue_pending: [] }
        : { [id]: { prompt: [1, id, graph] } },
    ),
  )
  const job = await jobs.adopt(id, original.id, 0)
  assert.equal(job.revision, 1)
  assert.deepEqual(store.get(original.id).graph, graph)
  assert.equal((await jobs.adopt(id, original.id, 0)).id, job.id)
  assert.equal(store.jobs().length, 1)
  assert.equal(store.versions(original.id).length, 1)
  await assert.rejects(jobs.adopt(crypto.randomUUID()), /未找到/)
  const restart = await app.inject({
    method: "POST",
    url: "/api/engine/restart",
    headers: { host: "localhost:6100", "x-comfy-agent": "1" },
  })
  assert.equal(restart.statusCode, 409)
})

test("重启等待原引擎退出且关闭后不能再次启动", async () => {
  let boots = 0,
    stops = 0
  const runtime = new Runtime(async (_, signal, stage) => {
    boots++
    stage("starting")
    await new Promise<void>((done) => signal.addEventListener("abort", () => done()))
    stops++
  })
  runtime.start()
  await runtime.restart()
  assert.equal(boots, 2)
  assert.equal(stops, 1)
  await runtime.close()
  assert.equal(stops, 2)
  assert.equal(await runtime.restart(), false)
})
