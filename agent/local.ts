import { traceImpact, impactNode } from "../shared/impact.ts"
import { planSampling, samplingRequest, samplerIds, samplingIntent } from "../shared/sampling.ts"
import { command, batch } from "./node-ops.ts"
import { engineLabels, isLink, type Graph, type Turn } from "../shared/types.ts"
import { options } from "../api/schema.ts"
import { Problem } from "../api/errors.ts"
import type { Comfy } from "../api/services/comfy.ts"
import { build } from "./workflow.ts"

function impactReply(graph: Graph, id: string) {
  if (!id) return "请输入节点编号，例如 /impact 5。"
  if (!Object.hasOwn(graph, id)) return "找不到这个节点，请在画布上确认编号。"
  const { direct, downstream, ends } = traceImpact(graph, [id])
  if (!downstream.length) return "节点 #" + id + " 没有连接到其他下游节点。"
  const labels = (ids: string[]) =>
    ids
      .slice(0, 8)
      .map((key) => (/^\d+(?::\d+)*$/.test(key) ? "#" + key : "自定义节点"))
      .join("、") + (ids.length > 8 ? " 等 " + ids.length + " 个节点" : "")
  return [
    "修改 #" + id + " 可能影响 " + downstream.length + " 个下游节点。",
    "直接相连　" + labels(direct),
    ends.length ? "分支末端　" + labels(ends) : "没有找到分支末端，请检查循环连线。",
  ].join("\n\n")
}

function parse(text: string, values: Turn["options"]) {
  const raw = { ...values }
  const size = text.match(/(\d{2,5})\s*[xX×*]\s*(\d{2,5})/)
  if (size) {
    raw.width = +size[1]
    raw.height = +size[2]
  }
  const steps = text.match(/(?:步数|steps?)\D{0,5}(\d+)/i)?.[1] ?? text.match(/(\d+)\s*步/)?.[1]
  const seed = text.match(/(?:种子|seed)\D{0,5}(\d+)/i)
  const cfg = text.match(/cfg\D{0,5}(\d+(?:\.\d+)?)/i)
  if (steps) raw.steps = Number(steps)
  if (seed) raw.seed = +seed[1]
  if (cfg) raw.cfg = +cfg[1]
  const model = text.match(/(?:模型|checkpoint)[\s:：改为成换用]+([^\s，,]+\.(?:safetensors|ckpt))/i)
  if (model) raw.checkpoint = model[1]
  const neg = text.match(/负(?:向|面)提示词[\s:：改为成换用]+(.+)/)
  if (neg) raw.negative = neg[1]
  const result = options.safeParse(raw)
  if (!result.success)
    throw new Problem(400, "请检查尺寸（64–4096 且为 8 的倍数）、步数（1–150）、CFG（0–30）和种子")
  return result.data
}

export async function local(
  g: Graph,
  { text, options: values }: Turn,
  comfy: Comfy,
  tool: (name: string) => void,
  lastError?: string,
) {
  const exists = Object.keys(g).length > 0
  const origin = impactNode(text)
  if (origin !== undefined) {
    tool("追踪下游节点")
    return { text: impactReply(g, origin) }
  }
  const sampling = samplingRequest(text, g)
  if (sampling || samplingIntent.test(text)) {
    if (values.mode === "inspect") return { text: "只读诊断模式下无法修改工作流。" }
    tool("核对采样分支")
    if (!sampling) return { text: "请指定采样器和参数，例如 /compare 5 steps=40 或 /tune 5 cfg=6。" }
    if (!sampling.id) return { text: "请先选择一个 K 采样器，再调整步数、CFG 或种子。" }
    const plan = planSampling(g, sampling)
    if (!plan.graph) return { text: plan.error }
    tool("校验工作流")
    const before = await comfy.diagnose(g)
    const after = await comfy.diagnose(plan.graph)
    const existing = new Set(before.issues)
    if (after.issues.some((issue) => !existing.has(issue)))
      return { text: "改动未保存。请检查节点定义和采样参数，或先修复工作流。" }
    const note = sampling.compare
      ? "已保留 #" +
        sampling.id +
        "，新增采样器 #" +
        plan.added[0] +
        "，对照图由 #" +
        plan.added[2] +
        " 输出。"
      : "已更新采样器 #" + sampling.id + "，涉及 " + plan.impact.downstream.length + " 个下游节点。"
    return {
      graph: plan.graph,
      text:
        note +
        (after.issues.length
          ? "运行前仍有 " + after.issues.length + " 项问题需要检查。"
          : "确认运行后才会出图。"),
    }
  }
  if (/^\/(choices|pick)\b/.test(text)) {
    tool("本机节点选项")
    const [, op, id, field, index] = /^\/(choices|pick)\s+(\S+)\s+(\S+)(?:\s+(\d+))?$/.exec(text) ?? []
    if (!id || !Object.hasOwn(g, id)) return { text: "请指定节点和输入名，例如 /choices 1 ckpt_name。" }
    const choices = await comfy.choices(g[id].class_type, field)
    if (op === "choices") {
      const start = Math.max(0, Number(index || 1) - 1)
      return {
        text:
          choices
            .slice(start, start + 40)
            .map((v, i) => start + i + 1 + ". " + v)
            .join("\n") || "没有可用选项。",
      }
    }
    if (values.mode === "inspect" || isLink(g[id].inputs[field]))
      return { text: "请退出只读诊断并确认参数未连接。" }
    const value = choices[Number(index) - 1]
    if (value === undefined) return { text: "请先用 /choices 查看可用的选项序号。" }
    const graph = command(g, "/set " + id + " " + field + " " + JSON.stringify(value))
    const d = await comfy.diagnose(graph)
    return { graph, text: ["已更新节点选项。", ...d.issues].join("\n\n") }
  }
  if (/^\/(set|connect|remove|add|disconnect|copy|batch)\b/.test(text)) {
    if (values.mode === "inspect") return { text: "只读诊断模式下无法修改工作流。" }
    tool("编辑节点")
    if (text.startsWith("/batch")) {
      let commands: unknown
      try {
        commands = JSON.parse(text.slice(6))
      } catch {
        throw new Problem(400, "请使用 JSON 指令数组")
      }
      const graph = batch(g, commands)
      const before = new Set((await comfy.diagnose(g)).issues)
      if ((await comfy.diagnose(graph)).issues.some((issue) => !before.has(issue)))
        throw new Problem(422, "批量修改产生新的校验问题，本次修改未保存。")
      return { graph, text: "已在一个版本中保存所有节点改动。" }
    }
    const graph = command(g, text)
    const d = await comfy.diagnose(graph)
    return { graph, text: ["已更新画布。", ...d.issues].join("\n\n") }
  }
  if (/^\/nodes\b/.test(text)) {
    tool("搜索节点")
    const q = text.slice(6).trim().toLowerCase()
    return {
      text:
        Object.keys(await comfy.catalog())
          .filter((t) => t.toLowerCase().includes(q))
          .slice(0, 80)
          .join(" · ") || "没有匹配节点",
    }
  }
  if (text === "/queue") {
    tool("查询队列")
    const q = await comfy.queue()
    return { text: "运行中 " + q.queue_running.length + " · 等待中 " + q.queue_pending.length }
  }
  if (text === "/status") {
    tool("检查内置引擎")
    const s = await comfy.status()
    return {
      text: engineLabels[s.phase],
    }
  }
  const o = parse(text, values)
  if (text === "/demo" && o.mode === "agent") {
    tool("创建连通性测试")
    const graph: Graph = {
      "1": {
        class_type: "EmptyImage",
        inputs: { width: 256, height: 256, batch_size: 1, color: 6940610 },
      },
      "2": {
        class_type: "SaveImage",
        inputs: { images: ["1", 0], filename_prefix: "ComfyUI-Agent-test" },
      },
    }
    return {
      graph,
      text: "已创建 256 × 256 纯色测试工作流。点击「运行工作流」可测试 ComfyUI 任务和图片回传，无需模型权重。",
    }
  }
  if (/^(?:\/models|列出模型|有哪些模型|查看模型|模型列表)/i.test(text)) {
    tool("查询模型")
    const models = await comfy.models()
    return {
      text: models.length
        ? "可用 Checkpoint\n\n" + models.map((m) => "- " + m).join("\n")
        : "当前没有可用的 Checkpoint。",
    }
  }
  if (o.mode === "inspect" || /^(?:\/check|检查|诊断|排错|调试|分析|解释|为什么|报错)/.test(text)) {
    tool("检查节点与连接")
    const d = await comfy.diagnose(g)
    const nodes = Object.values(g).map((n) => n._meta?.title || n.class_type)
    return {
      text: [
        exists
          ? "当前工作流包含 " + nodes.length + " 个节点。\n\n" + nodes.join(" → ")
          : "请先导入 API 格式 JSON，或输入画面描述。",
        d.online ? "已核对 ComfyUI 节点定义。" : "引擎尚未就绪，当前只检查图结构。",
        d.issues.length ? d.issues.map((v) => "- " + v).join("\n") : "未发现结构问题。",
        lastError ? "上次执行失败\n\n" + lastError : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    }
  }
  if (/^(运行|执行|开始生成|\/run)\s*[！!。]?$/.test(text))
    return {
      text: exists ? "请检查画布并点击「运行工作流」提交当前版本。" : "请先输入画面描述或导入工作流。",
    }
  if (/^(帮助|你好|hi|hello|\/help)[！!。]?$/i.test(text))
    return {
      text: "本地模式支持文生图、图生图和参数编辑。输入画面描述创建工作流，之后可以说「改成 768×1024，30 步」或「检查工作流」。输入 /impact 5 查看节点 5 的影响范围。输入「对照 40 步」可保留原采样器，另建分支。",
    }
  if (text.startsWith("/") && !/^\/new\b/.test(text))
    return { text: "未识别这条指令。输入 /commands 查看可用操作。" }
  let graph: Graph
  const fresh = !exists || o.image || /^(新建|重建|重新创建|\/new)/.test(text)
  if (fresh) {
    tool(o.image ? "搭建图生图工作流" : "搭建文生图工作流")
    o.checkpoint ||= await comfy.choose()
    graph = build(text.replace(/^(新建|重建|重新创建|\/new)\s*/, "") || text, o)
  } else {
    if (samplerIds(g).length > 1)
      return {
        text: "工作流有多个采样分支，请用 @ 选择要编辑的采样器。调整共享的提示词或画幅时，请直接选择对应节点。",
      }
    tool("编辑现有节点")
    graph = structuredClone(g)
    const sampler = Object.values(graph).find((n) => n.class_type === "KSampler")
    const size = Object.values(graph).find((n) =>
      ["EmptyLatentImage", "ImageScale"].includes(n.class_type),
    )
    const loader = Object.values(graph).find((n) => n.class_type === "CheckpointLoaderSimple")
    const encoded = (kind: string) => {
      const link = sampler?.inputs[kind]
      return isLink(link) && graph[link[0]]?.class_type === "CLIPTextEncode"
        ? graph[link[0]].inputs
        : null
    }
    function change(node: Graph[string]["inputs"] | null | undefined, field: string, value: unknown) {
      if (value === undefined) return
      if (!node || isLink(node[field]))
        throw new Problem(422, "不能直接修改 " + field + "，请使用画布或配置大模型处理自定义节点")
      node[field] = value
    }
    for (const name of ["steps", "cfg", "seed"] as const) change(sampler?.inputs, name, o[name])
    change(size?.inputs, "width", o.width)
    change(size?.inputs, "height", o.height)
    change(loader?.inputs, "ckpt_name", o.checkpoint)
    change(encoded("negative"), "text", o.negative)
    const prompt = text.match(/^(?:正向)?提示词[\s:：改为成换用]+(.+)/)?.[1]
    if (
      prompt ||
      !/(?:步数|steps?|\d+\s*步|\d\s*[xX×*]\s*\d|种子|seed|cfg|\.safetensors|\.ckpt|负[向面]提示词|应用参数)/i.test(
        text,
      )
    ) {
      const previous = encoded("positive")?.text
      change(
        encoded("positive"),
        "text",
        prompt || (/^(加上|增加|添加|再加)/.test(text) ? previous + ", " + text : text),
      )
    }
  }
  tool("校验工作流")
  const check = await comfy.diagnose(graph)
  const latent = Object.values(graph).find((n) =>
    ["EmptyLatentImage", "ImageScale"].includes(n.class_type),
  )?.inputs
  const sample = Object.values(graph).find((n) => n.class_type === "KSampler")?.inputs
  const summary = [
    latent && latent.width + " × " + latent.height,
    sample && sample.steps + " 步",
    sample && "CFG " + sample.cfg,
  ]
    .filter(Boolean)
    .join(" · ")
  const notes = check.issues.length ? check.issues.map((i) => "- " + i).join("\n") : "未发现结构问题。"
  return {
    graph,
    text: [
      fresh ? "已搭建" + (o.image ? "图生图" : "文生图") + "工作流。" : "已更新工作流。",
      summary,
      notes,
      check.online
        ? "确认参数后可点击「运行工作流」。"
        : "草稿已保存在本地。引擎就绪后可在画布中选择模型并运行。",
    ]
      .filter(Boolean)
      .join("\n\n"),
  }
}
