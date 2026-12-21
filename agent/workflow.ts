export { build } from "../shared/starter.ts"
import { isLink, type Graph } from "../shared/types.ts"

export type NodeInfo = {
  input: {
    required?: Record<
      string,
      [unknown, { min?: number; max?: number; options?: string[]; default?: unknown }?]
    >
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
