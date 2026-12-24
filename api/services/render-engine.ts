import { planOutputEdit, type OutputEdit } from "../../shared/output-edit.ts"
import { Runtime } from "../../comfyui/runtime.ts"
import { version } from "../../comfyui/install.ts"
import { z } from "zod"
import { sensitive } from "../../agent/privacy.ts"
import { hasBrokenInput, imageRoutes } from "../../agent/wiring.ts"
import { checkpoints, inspect, type Catalog } from "../../agent/workflow.ts"
import { engineLabels, type Graph, type Asset, type Status } from "../../shared/types.ts"
import type { Config } from "../config.ts"
import { Problem } from "../errors.ts"
import { graph, jobId } from "../schema.ts"

export class RenderEngine {
  private cached?: { until: number; data: Promise<Catalog> }
  readonly runtime: Runtime
  constructor(
    private cfg: Config,
    runtime = new Runtime(),
  ) {
    this.runtime = runtime
  }
  private async request(path: string, init: RequestInit = {}, timeout = 15000) {
    const phase = this.runtime.phase
    if (phase !== "ready" && !(phase === "starting" && path === "/studio/ready"))
      throw new Problem(503, engineLabels[phase] + "，请查看工作台设置")
    try {
      const response = await this.runtime.request(path, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(timeout),
      })
      if (!response.ok) {
        // Upstream bodies can contain input values, credentials and filesystem paths.
        await response.body?.cancel()
        throw new Problem(502, "内置引擎请求失败（" + response.status + "），请检查引擎状态与请求参数")
      }
      return response
    } catch (e) {
      if (e instanceof Problem) throw e
      throw new Problem(503, "内置引擎暂不可用，请查看工作台设置")
    }
  }
  private async json<T>(path: string, init?: RequestInit, timeout?: number): Promise<T> {
    const response = await this.request(path, init, timeout)
    try {
      return (await response.json()) as T
    } catch {
      throw new Problem(502, "内置引擎返回了无效数据")
    }
  }
  async status(): Promise<Status> {
    const status = {
      resources: this.cfg.localWorkspace,
      version,
      model: this.cfg.key ? (sensitive(this.cfg.model, this.cfg, true) ? "LLM" : this.cfg.model) : null,
    }
    const pipe = this.runtime.pipe
    try {
      const data = await this.json<{ engine: string; version: string }>("/studio/ready", {}, 2200)
      if (
        data.engine !== "embedded" ||
        data.version !== version ||
        this.runtime.pipe !== pipe ||
        this.runtime.phase === "failed"
      )
        throw Error("Embedded engine unavailable")
      if (this.runtime.phase === "starting") this.runtime.phase = "ready"
      return { ...status, phase: this.runtime.phase, online: true }
    } catch {
      if (pipe === this.runtime.pipe && this.runtime.phase === "ready") this.runtime.phase = "starting"
      return { ...status, phase: this.runtime.phase, online: false }
    }
  }
  invalidate() {
    this.cached = undefined
  }
  catalog(refresh = false) {
    if (!refresh && this.cached && this.cached.until > Date.now()) return this.cached.data
    const data = this.json<Catalog>("/object_info").catch((e) => {
      this.cached = undefined
      throw e
    })
    this.cached = { data, until: Date.now() + 30000 }
    return data
  }
  async imageRoutes() {
    const catalog = await this.catalog().catch(() => undefined)
    if (!catalog) return {}
    const routes = imageRoutes(catalog)
    for (const [name, route] of Object.entries(routes)) {
      if (sensitive(name, this.cfg) || sensitive(route.input, this.cfg)) delete routes[name]
    }
    return routes
  }
  async models() {
    return checkpoints(await this.json<Catalog>("/object_info/CheckpointLoaderSimple"))
  }
  async choices(type: string, field: string) {
    const catalog = await this.catalog()
    if (
      !Object.hasOwn(catalog, type) ||
      /(?:secret|password|credential|authorization|cookie|token|api[_-]?key)/i.test(field)
    )
      return []
    const input = catalog[type].input
    const spec = input.required?.[field] ?? input.optional?.[field]
    if (!Array.isArray(spec)) return []
    const values: unknown = Array.isArray(spec[0])
      ? spec[0]
      : spec[0] === "COMBO"
        ? (spec[1] as { options?: unknown })?.options
        : []
    return Array.isArray(values)
      ? values.filter(
          (v): v is string =>
            typeof v === "string" &&
            v.length > 0 &&
            v.length <= 400 &&
            !/^(?:[a-z]:|[\\/]|~)|[\r\n]/i.test(v) &&
            !sensitive(v, this.cfg, true),
        )
      : []
  }
  async choose() {
    return this.cfg.checkpoint || (await this.models().catch(() => []))[0] || ""
  }
  async diagnose(graph: Graph) {
    const catalog = await this.catalog().catch(() => undefined)
    const issues = inspect(graph, catalog)
    if (catalog && Object.values(graph).some((n) => !Object.hasOwn(catalog, n.class_type)))
      issues.push("请到工作台「模型与节点」中检查缺失节点的安装和启用状态")
    return {
      online: !!catalog,
      issues,
      ...(catalog && issues.length && hasBrokenInput(graph, catalog) ? { brokenLinks: true } : {}),
    }
  }
  async reviewOutput(current: Graph, edit: OutputEdit) {
    const plan = planOutputEdit(current, edit, await this.imageRoutes())
    if (!plan.graph) return { error: plan.error } as const
    const report = await this.reviewChange(current, plan.graph)
    if (!report.accepted) return { error: "分支校验失败，原工作流已保留。" } as const
    return {
      output: plan.output,
      graph: plan.graph,
      copies: plan.copies,
      issues: report.issues,
    } as const
  }
  async reviewChange(current: Graph, draft: Graph) {
    const before = await this.diagnose(current)
    const after = await this.diagnose(draft)
    const known = new Set(before.issues)
    return {
      ...after,
      accepted: (!before.online || after.online) && after.issues.every((issue) => known.has(issue)),
    }
  }
  async submit(graph: Graph, targets?: string[]) {
    if (sensitive(JSON.stringify(graph), this.cfg, true))
      throw new Problem(400, "工作流包含本地路径或敏感数据，已阻止提交。")
    const catalog = await this.catalog(true)
    if (targets) {
      if (targets.some((id) => !Object.hasOwn(graph, id) || !catalog[graph[id].class_type]?.output_node))
        throw new Problem(422, "当前引擎中找不到所选输出")
      if (
        Object.entries(graph).some(
          ([id, n]) => catalog[n.class_type]?.output_node && !targets.includes(id),
        )
      )
        throw new Problem(422, "所选分支依赖其他输出节点，请检查连线或运行完整工作流")
    }
    const issues = inspect(graph, catalog)
    if (issues.length) throw new Problem(422, issues.slice(0, 10).join("\n"))
    const result = await this.json<{ prompt_id: string }>(
      "/prompt",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_id: crypto.randomUUID(),
          prompt: graph,
          partial_execution_targets: targets,
        }),
      },
      30000,
    )
    if (!jobId.safeParse(result.prompt_id).success) throw new Problem(502, "内置引擎未返回有效的任务 ID")
    return result.prompt_id
  }
  async free() {
    const response = await this.request("/free", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ unload_models: true, free_memory: true }),
    })
    await response.body?.cancel()
    return { requested: true }
  }
  queue() {
    return this.json<{ queue_running: unknown[][]; queue_pending: unknown[][] }>("/queue")
  }
  async queuedGraph(id: string) {
    const queue = await this.queue()
    const item =
      [...queue.queue_running, ...queue.queue_pending].find((row) => row[1] === id) ??
      (await this.json<Record<string, { prompt?: unknown[] }>>("/history/" + id))[id]?.prompt
    if (item?.[1] !== id) throw new Problem(404, "未找到画布任务")
    return graph.parse(item[2])
  }
  async history(id: string) {
    type History = {
      outputs: Record<string, Record<string, unknown>>
      status?: {
        status_str: string
        messages?: [string, { exception_message?: string; node_id?: string }][]
      }
    }
    const item = (await this.json<Record<string, History>>("/history/" + id))[id]
    if (!item) return
    if (item.status?.status_str === "error") {
      const problem = item.status.messages?.find(([e]) => e === "execution_error")?.[1]
      // Only forward known categories. Job errors can become model context.
      const node = String(problem?.node_id ?? "")
      const prefix = /^\d{1,12}$/.test(node) ? "节点 " + node + " · " : ""
      const reason = /out of memory/i.test(problem?.exception_message ?? "")
        ? "out of memory（内存或显存不足）"
        : "执行中断或失败，请检查节点参数和模型"
      return { error: prefix + reason, assets: [] }
    }
    const assets: Asset[] = []
    const asset = z.object({
      filename: z.string().regex(/^[^/\\]+$/),
      subfolder: z.string().default(""),
      type: z.enum(["output", "temp"]),
    })
    for (const [nodeId, output] of Object.entries(item.outputs || {})) {
      for (const list of Object.values(output))
        if (Array.isArray(list))
          for (const file of list) {
            const result = asset.safeParse(file)
            if (result.success && !result.data.subfolder.includes(".."))
              assets.push({ ...result.data, nodeId })
          }
    }
    return { error: "", assets }
  }
  cancel(id: string) {
    return this.json<{ cancelled: boolean }>("/api/jobs/" + id + "/cancel", { method: "POST" })
  }
  async view(asset: Asset) {
    const response = await this.request(
      "/view?" +
        new URLSearchParams({ filename: asset.filename, subfolder: asset.subfolder, type: asset.type }),
      {},
      60000,
    )
    const type = response.headers.get("content-type")?.split(";")[0] || ""
    if (
      !/^(image\/(png|jpeg|webp|gif|avif)|video\/(mp4|webm)|audio\/(flac|wav|x-wav|mpeg|ogg))$/.test(
        type,
      )
    )
      throw new Problem(422, "暂不支持此文件格式")
    return { type, body: response.body! }
  }
  async upload(input: Buffer, mime: string) {
    const ok =
      mime === "image/png"
        ? input.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
        : mime === "image/jpeg"
          ? input.subarray(0, 3).toString("hex") === "ffd8ff"
          : input.toString("ascii", 8, 12) === "WEBP"
    if (!ok) throw new Problem(400, "图片格式无效")
    const name = crypto.randomUUID() + "." + mime.split("/")[1]
    const form = new FormData()
    form.set("image", new Blob([new Uint8Array(input)], { type: mime }), name)
    form.set("subfolder", "comfy-agent")
    const data = await this.json<{ name: string; subfolder: string }>("/upload/image", {
      method: "POST",
      body: form,
    })
    if (data.name !== name || data.subfolder !== "comfy-agent")
      throw new Problem(502, "无法确认上传路径")
    return { image: data.subfolder + "/" + data.name }
  }
}
