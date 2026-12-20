import type { FastifyInstance, FastifyRequest } from "fastify"
import { z } from "zod"
import { respond } from "../../agent/index.ts"
import type { Event } from "../../shared/types.ts"
import type { Services } from "../server.ts"
import { id, turn, graph, revision } from "../schema.ts"
import { Problem, messageOf } from "../errors.ts"

const chatId = (req: FastifyRequest) => z.object({ id }).parse(req.params).id
const root = "/api/sessions"
export function sessions(app: FastifyInstance, { cfg, store, comfy, jobs }: Services) {
  const active = new Set<string>()
  function available(req: FastifyRequest) {
    const key = chatId(req)
    if (active.has(key)) throw new Problem(409, "当前对话正忙，请稍后再试")
    return key
  }
  app.get(root, () => store.list())
  app.post(root, () => store.create())
  app.get(root + "/:id", (r) => store.get(chatId(r)))
  app.patch(root + "/:id", (r) =>
    store.rename(
      available(r),
      z.object({ title: z.string().trim().min(1).max(100) }).parse(r.body).title,
    ),
  )
  app.delete(root + "/:id", (r) => {
    store.remove(available(r))
    return { ok: true }
  })
  app.get(root + "/:id/versions", (r) => store.versions(chatId(r)))
  app.get(root + "/:id/versions/:version", (r) =>
    store.graph(
      chatId(r),
      z.object({ version: z.coerce.number().int().positive() }).parse(r.params).version,
    ),
  )
  app.put(root + "/:id/graph", (r) => {
    const body = z
      .object({ revision, graph, label: z.string().trim().min(1).max(80).default("编辑工作流") })
      .parse(r.body)
    return store.save(available(r), body.revision, body.graph, body.label)
  })
  app.post(root + "/:id/run", async (r) => {
    const key = available(r)
    active.add(key)
    try {
      return await jobs.run(key, z.object({ revision }).parse(r.body).revision)
    } finally {
      active.delete(key)
    }
  })
  app.post(root + "/:id/chat", async (r, reply) => {
    const key = available(r)
    const input = turn.parse(r.body)
    const chat = store.check(key, input.revision)
    if (!chat.revision && input.initialGraph) chat.graph = input.initialGraph
    const lastError = store.jobs().find((j) => j.session === key)?.error
    active.add(key)
    const abort = new AbortController()
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(150000)])
    reply.hijack()
    const res = reply.raw
    res.writeHead(200, {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
    })
    res.on("close", () => abort.abort())
    const emit = (event: Event) => {
      if (!res.destroyed) res.write(JSON.stringify(event) + "\n")
    }
    try {
      const answer = await respond(cfg, comfy, chat, input, signal, emit, lastError)
      signal.throwIfAborted()
      const session = store.save(
        key,
        input.revision,
        answer.graph ? graph.parse(answer.graph) : undefined,
        input.text,
        answer,
      )
      emit({ type: "done", session, action: answer.action })
    } catch (error) {
      r.log.warn({ aborted: signal.aborted }, "incomplete turn")
      emit({ type: "error", value: signal.aborted ? "请求超时或已停止" : messageOf(error) })
    } finally {
      active.delete(key)
      res.end()
    }
  })
}
