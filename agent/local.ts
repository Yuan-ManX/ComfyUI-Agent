import { command } from "./node-ops.ts"
import { engineLabels, isLink, type Graph, type Turn } from "../shared/types.ts"
import { options } from "../api/schema.ts"
import { Problem } from "../api/errors.ts"
import type { Comfy } from "../api/services/comfy.ts"
import { build } from "./workflow.ts"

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
  if (/^\/(set|connect|remove|add)\b/.test(text)) {
    if (values.mode === "inspect") return { text: "只读诊断模式下无法修改工作流。" }
    tool("编辑节点")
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
    tool("查询设备")
    const s = await comfy.status()
    return {
      text:
        s.phase === "external"
          ? s.online
            ? "ComfyUI 已连接 " + s.device
            : "ComfyUI 未连接"
          : engineLabels[s.phase] + " " + s.device,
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
      text: "本地模式支持文生图、图生图和参数编辑。输入画面描述创建工作流，之后可以说「改成 768×1024，30 步」或「检查工作流」。配置 LLM_API_KEY 可开启自由对话。",
    }
  let graph: Graph
  const fresh = !exists || o.image || /^(新建|重建|重新创建|\/new)/.test(text)
  if (fresh) {
    tool(o.image ? "搭建图生图工作流" : "搭建文生图工作流")
    o.checkpoint ||= await comfy.choose()
    graph = build(text.replace(/^(新建|重建|重新创建|\/new)\s*/, "") || text, o)
  } else {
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
