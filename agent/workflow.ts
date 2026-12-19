import { isLink, type Graph, type Options } from "../shared/types.ts"

export type NodeInfo = {
  input: {
    required?: Record<string, [unknown, { min?: number; max?: number; options?: string[] }?]>
    optional?: Record<string, [unknown, unknown?]>
  }
  output?: string[]
  output_node?: boolean
  category?: string
}
export type Catalog = Record<string, NodeInfo>
export function checkpoints(c: Catalog) {
  const entry = c.CheckpointLoaderSimple?.input.required?.ckpt_name
  return (Array.isArray(entry?.[0]) ? entry[0] : entry?.[1]?.options || []) as string[]
}
export function build(prompt: string, o: Options = { mode: "agent" }): Graph {
  const g: Graph = {
    "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: o.checkpoint || "" } },
    "2": {
      class_type: "CLIPTextEncode",
      _meta: { title: "正向提示词" },
      inputs: { text: prompt, clip: ["1", 1] },
    },
    "3": {
      class_type: "CLIPTextEncode",
      _meta: { title: "负向提示词" },
      inputs: { text: o.negative ?? "low quality, blurry, watermark, text", clip: ["1", 1] },
    },
    "4": {
      class_type: "EmptyLatentImage",
      inputs: { width: o.width ?? 1024, height: o.height ?? 1024, batch_size: 1 },
    },
    "5": {
      class_type: "KSampler",
      inputs: {
        model: ["1", 0],
        positive: ["2", 0],
        negative: ["3", 0],
        latent_image: ["4", 0],
        seed: o.seed ?? Math.floor(Math.random() * 2 ** 32),
        steps: o.steps ?? 24,
        cfg: o.cfg ?? 7,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: o.image ? 0.65 : 1,
      },
    },
    "6": { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } },
    "7": { class_type: "SaveImage", inputs: { images: ["6", 0], filename_prefix: "ComfyUI-Agent" } },
  }
  if (o.image) {
    g["8"] = { class_type: "LoadImage", inputs: { image: o.image } }
    g["9"] = {
      class_type: "ImageScale",
      inputs: {
        image: ["8", 0],
        width: o.width ?? 1024,
        height: o.height ?? 1024,
        upscale_method: "lanczos",
        crop: "center",
      },
    }
    g["4"] = { class_type: "VAEEncode", inputs: { pixels: ["9", 0], vae: ["1", 2] } }
  }
  return g
}
export function inspect(g: Graph, catalog?: Catalog): string[] {
  const issues = new Set<string>()
  const seen = new Set<string>(),
    path = new Set<string>()
  function visit(id: string) {
    if (path.has(id)) {
      issues.add("节点 " + id + " 存在循环连接")
      return
    }
    if (seen.has(id)) return
    seen.add(id)
    path.add(id)
    const { class_type: type, inputs } = g[id]
    const label = id + " · " + type + " "
    const info = catalog && Object.hasOwn(catalog, type) ? catalog[type] : undefined
    if (catalog && !info) issues.add(label + "未安装或未加载")
    for (const field of Object.keys(info?.input.required || {})) {
      if (!Object.hasOwn(inputs, field)) issues.add(label + "缺少 " + field)
    }
    if (type === "CheckpointLoaderSimple" && !inputs.ckpt_name)
      issues.add(label + "请选择 Checkpoint 模型")
    for (const [field, value] of Object.entries(inputs)) {
      if (type === "CheckpointLoaderSimple" && field === "ckpt_name" && !value) continue
      const spec = info?.input.required?.[field] ?? info?.input.optional?.[field]
      const expected = spec?.[0]
      const loc = label + field
      if (value === null) issues.add(loc + " 尚未设置或连接")
      if (isLink(value)) {
        const [src, index] = value
        if (!Object.hasOwn(g, src)) {
          issues.add(loc + " 来源节点 " + src + " 不存在")
          continue
        }
        const ports = catalog?.[g[src].class_type]?.output
        if (index < 0 || (ports && index >= ports.length)) issues.add(loc + " 输出序号无效")
        else if (
          ports &&
          typeof expected === "string" &&
          expected !== "*" &&
          ports[index] !== "*" &&
          !expected.split(",").includes(ports[index])
        )
          issues.add(loc + " 需要 " + expected + "，收到 " + ports[index])
        visit(src)
      } else {
        const limits = spec?.[1] as { min?: number; max?: number; options?: unknown[] } | undefined
        const choices = Array.isArray(expected)
          ? expected
          : expected === "COMBO"
            ? limits?.options
            : null
        // LoadImage lists only the root input folder. ComfyUI validates uploaded subpaths at execution.
        const uploaded =
          type === "LoadImage" &&
          field === "image" &&
          typeof value === "string" &&
          /^comfy-agent\/[a-f0-9-]+\.(png|jpeg|webp)$/.test(value)
        if (!uploaded && choices && !choices.includes(value)) issues.add(loc + " 不在可选列表中")
        if (expected === "INT" || expected === "FLOAT") {
          if (
            typeof value !== "number" ||
            (expected === "INT" && !Number.isInteger(value)) ||
            value < (limits?.min ?? -Infinity) ||
            value > (limits?.max ?? Infinity)
          )
            issues.add(loc + " 数值无效或越界")
        }
        if (
          (expected === "STRING" && typeof value !== "string") ||
          (expected === "BOOLEAN" && typeof value !== "boolean")
        )
          issues.add(loc + " 类型错误")
      }
    }
    path.delete(id)
  }
  for (const id of Object.keys(g)) visit(id)
  if (!Object.keys(g).length) issues.add("还没有工作流")
  else if (
    !Object.values(g).some((n) =>
      catalog ? catalog[n.class_type]?.output_node : /Save|Preview|Output/.test(n.class_type),
    )
  )
    issues.add("找不到输出节点")
  return Array.from(issues)
}
