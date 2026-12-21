import type { FastifyInstance, FastifyRequest } from "fastify"
import { z } from "zod"
import { planRepairs, applyRepairs } from "../../agent/wiring.ts"
import { translator } from "../../shared/feedback.ts"
import { respond } from "../../agent/index.ts"
import { branchRequest, branchCommand } from "../../shared/branch-prompt.ts"
import { outputId } from "../../shared/branches.ts"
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
  const repairRequest = z.strictObject({
    revision,
    language: turn.shape.language,
    choices: z
      .array(
        z.strictObject({
          node: z.string().max(160).regex(outputId),
          field: z.string().min(1).max(64),
          source: z.string().max(160).regex(outputId),
          slot: z.int().nonnegative(),
        }),
      )
      .min(1)
      .max(50)
      .optional(),
  })
  app.post(root + "/:id/repairs", async (r) => {
    const key = available(r)
    const body = repairRequest.parse(r.body)
    const chat = store.check(key, body.revision)
    if (!chat.revision) throw new Problem(409, "请先保存工作流")
    active.add(key)
    try {
      const catalog = await comfy.catalog(!!body.choices)
      const previous = chat.revision > 1 ? store.graph(key, chat.revision - 1) : undefined
      if (!body.choices) return planRepairs(chat.graph, catalog, previous)
      const result = applyRepairs(chat.graph, catalog, body.choices, previous)
      if (!result) throw new Problem(422, "连线组合无效或节点定义已变化，请重新检查。")
      const say = translator(body.language)
      return store.save(key, body.revision, graph.parse(result.draft), say("修复连线"), {
        text: say(
          "已修复 {0} 条连线，保存为 v{1}。剩余问题 {2} 个。",
          body.choices.length,
          body.revision + 1,
          result.remaining,
        ),
        tools: ["修复连线", "校验工作流"],
      })
    } finally {
      active.delete(key)
    }
  })
  // Separate routes prevent older servers from silently ignoring a selection.
  const fullRun = z.strictObject({ revision })
  const outputRun = fullRun.extend({
    targets: z.array(z.string().max(160).regex(outputId)).min(1).max(500),
  })
  app.post(root + "/:id/run", (r) => submit(r, fullRun.parse(r.body)))
  app.post(root + "/:id/run/outputs", (r) => submit(r, outputRun.parse(r.body)))
  async function submit(r: FastifyRequest, body: { revision: number; targets?: string[] }) {
    const key = available(r)
    active.add(key)
    try {
      return await jobs.run(key, body.revision, body.targets)
    } finally {
      active.delete(key)
    }
  }
  app.post(root + "/:id/chat", async (r, reply) => {
    const key = available(r)
    const input = turn.parse(r.body)
    const chat = store.check(key, input.revision)
    if (!chat.revision && input.initialGraph) chat.graph = input.initialGraph
    const lastError = store.jobs().find((j) => j.session === key && j.revision === chat.revision)?.error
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
      const answer = await respond(cfg, comfy, chat, input, signal, emit, lastError, () =>
        chat.revision > 1 ? store.graph(key, chat.revision - 1) : undefined,
      )
      signal.throwIfAborted()
      // The new text belongs to the graph, not version labels or future chat history.
      const edit = branchRequest(input.text)
      const session = store.save(
        key,
        input.revision,
        answer.graph ? graph.parse(answer.graph) : undefined,
        edit ? branchCommand({ ...edit, text: "" }).trim() : input.text,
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
