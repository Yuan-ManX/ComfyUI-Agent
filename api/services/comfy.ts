import { Runtime } from "../../comfyui/runtime.ts"
import { version } from "../../comfyui/install.ts"
import { z } from "zod"
import { sensitive } from "../../agent/privacy.ts"
import { checkpoints, inspect, type Catalog } from "../../agent/workflow.ts"
import { engineLabels, type Graph, type Asset, type Status } from "../../shared/types.ts"
import type { Config } from "../config.ts"
import { Problem } from "../errors.ts"
import { graph, jobId } from "../schema.ts"

export class Comfy {
  private cached?: { until: number; data: Promise<Catalog> }
  readonly runtime: Runtime
  constructor(
    private cfg: Config,
    runtime = new Runtime(cfg),
  ) {
    this.runtime = runtime
  }
  private async request(path: string, init: RequestInit = {}, timeout = 15000) {
    const phase = this.runtime.phase
    if (phase !== "external" && phase !== "ready" && !(phase === "starting" && path === "/system_stats"))
      throw new Problem(503, engineLabels[phase] + "，请查看工作台设置")
    try {
      const response = await fetch(this.cfg.comfy + path, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(timeout),
        headers: {
          ...init.headers,
          ...(this.cfg.comfyKey ? { Authorization: "Bearer " + this.cfg.comfyKey } : {}),
        },
      })
      if (!response.ok) {
        // Upstream bodies can contain input values, credentials and filesystem paths.
        await response.body?.cancel()
        throw new Problem(502, "ComfyUI 请求失败（" + response.status + "），请检查引擎状态与请求参数")
      }
      return response
    } catch (e) {
      if (e instanceof Problem) throw e
      throw new Problem(
        503,
        phase === "external"
          ? "连接 ComfyUI 失败，请检查服务和 COMFY_URL"
          : "本地引擎暂不可用，请查看工作台设置",
      )
    }
  }
  private async json<T>(path: string, init?: RequestInit, timeout?: number): Promise<T> {
    const response = await this.request(path, init, timeout)
    try {
      return (await response.json()) as T
    } catch {
      throw new Problem(502, "ComfyUI 返回了无效数据")
    }
  }
  async status(): Promise<Status> {
    const status = {
      resources: this.cfg.engine === "managed" && !this.cfg.origin && this.cfg.host === "127.0.0.1",
      version: this.cfg.engine === "managed" ? version : undefined,
      model: this.cfg.key ? (sensitive(this.cfg.model, this.cfg, true) ? "LLM" : this.cfg.model) : null,
      comfy: new URL(this.cfg.comfy).origin,
      comfyUI: this.cfg.comfyUI,
    }
    try {
      const data = await this.json<{
        system?: { comfyui_version?: string }
        devices?: { name: string }[]
      }>("/system_stats", {}, 2200)
      if (
        this.cfg.engine === "managed" &&
        (data.system?.comfyui_version !== version || this.runtime.phase === "failed")
      )
        throw new Error("Local ComfyUI is unavailable")
      if (this.runtime.phase === "starting") this.runtime.phase = "ready"
      return {
        ...status,
        phase: this.runtime.phase,
        online: true,
        device:
          data.devices?.[0]?.name && !sensitive(data.devices[0].name, this.cfg, true)
            ? data.devices[0].name
            : "",
      }
    } catch {
      if (this.runtime.phase === "ready") this.runtime.phase = "starting"
      return { ...status, phase: this.runtime.phase, online: false, device: "" }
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
  async models() {
    return checkpoints(await this.json<Catalog>("/object_info/CheckpointLoaderSimple"))
  }
  async choose() {
    return this.cfg.checkpoint || (await this.models().catch(() => []))[0] || ""
  }
  async diagnose(graph: Graph) {
    const catalog = await this.catalog().catch(() => undefined)
    const issues = inspect(graph, catalog)
    const missing = Object.values(graph)
      .map((n) => n.class_type)
      .filter((t) => catalog && !Object.hasOwn(catalog, t))
    if (missing.length) {
      const map = await this.json<Record<string, [string[], unknown]>>(
        "/customnode/getmappings?mode=local",
        {},
        4000,
      ).catch(() => null)
      if (map)
        for (const [pack, [nodes]] of Object.entries(map)) {
          const found = nodes.filter((n) => missing.includes(n))
          if (found.length) issues.push(found.join(", ") + " 可在 Manager 中检查节点包 " + pack)
        }
    }
    return { online: !!catalog, issues }
  }
  async submit(graph: Graph) {
    if (this.cfg.engine === "external" && sensitive(JSON.stringify(graph), this.cfg, true))
      throw new Problem(400, "工作流包含本地路径或敏感数据，已阻止提交至外部引擎。")
    const issues = inspect(graph, await this.catalog(true))
    if (issues.length) throw new Problem(422, issues.slice(0, 10).join("\n"))
    const result = await this.json<{ prompt_id: string }>(
      "/prompt",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_id: crypto.randomUUID(), prompt: graph }),
      },
      30000,
    )
    if (!jobId.safeParse(result.prompt_id).success) throw new Problem(502, "ComfyUI 未返回有效的任务 ID")
    return result.prompt_id
  }
  queue() {
    return this.json<{ queue_running: unknown[][]; queue_pending: unknown[][] }>("/queue")
  }
  async nativeGraph(id: string) {
    if (this.cfg.engine !== "managed") throw new Problem(403, "仅支持本地引擎")
    const queue = await this.queue()
    const item =
      [...queue.queue_running, ...queue.queue_pending].find((row) => row[1] === id) ??
      (await this.json<Record<string, { prompt?: unknown[] }>>("/history/" + id))[id]?.prompt
    if (item?.[1] !== id) throw new Problem(404, "未找到原生任务")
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
