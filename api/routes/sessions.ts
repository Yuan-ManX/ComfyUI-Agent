import { planRecall } from "../../agent/recall.ts"
import { sensitive } from "../../agent/privacy.ts"
import { isImageOutput } from "../../shared/branches.ts"
import { nodeIdPattern } from "../../shared/graph.ts"
import type { FastifyInstance, FastifyRequest } from "fastify"
import { z } from "zod"
import { planRepairs, applyRepairs } from "../../agent/wiring.ts"
import { translator } from "../../shared/feedback.ts"
import { respond } from "../../agent/index.ts"
import { resolveOutputText, outputRequest, outputLabel } from "../../shared/output-edit.ts"
import type { Event } from "../../shared/types.ts"
import type { Services } from "../server.ts"
import { id, turn, graph, revision } from "../schema.ts"
import { Problem, messageOf } from "../errors.ts"

const chatId = (req: FastifyRequest) => z.object({ id }).parse(req.params).id
const root = "/api/sessions"
export function sessions(app: FastifyInstance, { cfg, store, renderEngine, jobs }: Services) {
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
  const outputId = z.string().regex(nodeIdPattern).max(160)
  const recallRequest = z.strictObject({
    revision,
    source: z.int().positive(),
    output: outputId.optional(),
    confirmTarget: outputId.optional(),
    language: turn.shape.language,
  })
  app.post(root + "/:id/recall", async (r) => {
    const key = available(r)
    const { revision, source, output, confirmTarget, language } = recallRequest.parse(r.body)
    const chat = store.check(key, revision)
    if (source >= revision) throw new Problem(422, "请选择更早的工作流版本。")
    const history = store.graph(key, source)
    const outputs = Object.keys(history).filter((id) => isImageOutput(id, history[id].class_type))
    if (!output && !confirmTarget) return { outputs }
    if (!output || !outputs.includes(output)) throw new Problem(422, "请重新选择画布上的图像输出节点")
    active.add(key)
    try {
      const catalog = await renderEngine.catalog(!!confirmTarget).catch(() => undefined)
      const plan = planRecall(chat.graph, history, output, catalog)
      if (!plan.graph) throw new Problem(422, plan.error)
      if (!confirmTarget)
        return {
          outputs,
          target: plan.target,
          nodes: plan.nodes.map((n) => (sensitive(n.type, cfg, true) ? { ...n, type: "—" } : n)),
        }
      if (confirmTarget !== plan.target || Object.hasOwn(chat.graph, plan.target))
        throw new Problem(409, "请重新核对找回的分支。")
      const review = await renderEngine.reviewChange(chat.graph, plan.graph)
      if (!review.accepted) throw new Problem(422, "分支校验失败，原工作流已保留。")
      const say = translator(language)
      const session = store.save(
        key,
        revision,
        graph.parse(plan.graph),
        "/recall " + source + " " + output,
        {
          text:
            say("已将 v{0} 的输出 #{1} 接回画布，新增输出 #{2}。", source, output, plan.target) +
            " " +
            (review.issues.length
              ? say("运行前仍有 {0} 项问题需要检查。", review.issues.length)
              : say("确认运行后才会出图。")),
          tools: ["找回分支", "校验工作流"],
        },
      )
      return { session, target: plan.target }
    } finally {
      active.delete(key)
    }
  })
  const repairRequest = z.strictObject({
    revision,
    language: turn.shape.language,
    choices: z
      .array(
        z.strictObject({
          node: z.string().max(160).regex(nodeIdPattern),
          field: z.string().min(1).max(64),
          source: z.string().max(160).regex(nodeIdPattern),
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
      const catalog = await renderEngine.catalog(!!body.choices)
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
    targets: z.array(z.string().max(160).regex(nodeIdPattern)).min(1).max(500),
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
    const resolved = resolveOutputText(input.text, chat.graph, input.selected)
    if (resolved === null)
      throw new Problem(400, translator(input.language)("请重新选择画布上的图像输出节点"))
    input.text = resolved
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
      const answer = await respond(
        cfg,
        renderEngine,
        chat,
        input,
        signal,
        emit,
        lastError,
        (version = chat.revision - 1) =>
          version > 0 && version < chat.revision ? store.graph(key, version) : undefined,
      )
      signal.throwIfAborted()
      // The new text belongs to the graph, not version labels or future chat history.
      const edit = outputRequest(input.text)
      const session = store.save(
        key,
        input.revision,
        answer.graph ? graph.parse(answer.graph) : undefined,
        edit
          ? outputLabel(edit)
          : answer.action?.name === "remix" && answer.tools.includes("工作台指令")
            ? "/remix"
            : input.text,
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
