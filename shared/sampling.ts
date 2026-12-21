import { fitsWorkflow, indexInputs } from "./graph.ts"
import { translator } from "./feedback.ts"
import { isLink, type Graph } from "./types.ts"
import { traceImpact } from "./impact.ts"

export const samplingFields = ["steps", "cfg", "seed"] as const
export type SamplingField = (typeof samplingFields)[number]
export type Sampling = {
  id: string
  compare: boolean
  series?: { field: SamplingField; points: number[] }
  values: Partial<Record<SamplingField, number>>
}

export const samplerIds = (graph: Graph) =>
  Object.keys(graph).filter((id) => graph[id].class_type === "KSampler")

const comparePrefix =
  /^(?:对照|比较|另试一版|新增对照分支|compare|comparar|compara|比較|비교)(?=\s*(?:#|\d|[，,]|CFG|seed|steps?|采样步数|步数|种子|随机种子|ステップ|シード|스텝|단계|시드|pasos?|semilla|节点|$))/i
const compareSuffix = /(?:を比較|비교)[。.!！]?$/
// Only treat numeric comparisons as commands. Leave descriptive prompts untouched.
export function samplingIntent(text: string) {
  return (
    comparePrefix.test(text) ||
    (/^(?:#?\d|CFG|ステップ|シード|스텝|단계|시드)/i.test(text) && compareSuffix.test(text)) ||
    explicitIntent.test(text)
  )
}
const explicitIntent =
  /^(?:\/(?:tune|compare)\b|(?:节点\s*#?|#)\d+\s*(?:步数|采样步数|种子|cfg|seed|steps?|ステップ|シード|스텝|단계|시드|pasos?|semilla|改为|改成|调整为|\d+\s*步))/i
export const numericId = (id: string) => /^\d+(?::\d+)*$/.test(id)

export function seriesPoints(raw: string): number[] {
  if (raw.length > 192) return []
  const parts = raw.trim().split(/\s*[,，、;；]\s*|\s+/)
  if (parts.length > 6 || parts.some((part) => !/^\d+(?:\.\d+)?(?:e[-+]?\d+)?$/i.test(part))) return []
  return parts.map(Number)
}
function parseSeries(body: string): Sampling["series"] {
  if (body.length > 192) return
  const list = body.replace(/,?\s+(?:and|y)\s+|(?:と|和|와|과)/gi, ",")
  const prefix =
    /^(steps?|pasos?|步数|采样步数|ステップ数?|스텝|단계|cfg|seeds?|semillas?|种子|随机种子|シード|시드)\s*[=:：]?\s*(.+)$/i.exec(
      list,
    )
  const suffix = /^(.+?)(?:步|steps?|pasos?|ステップ|스텝|단계)$/i.exec(list)
  if (!prefix && !suffix) return
  const points = seriesPoints(prefix ? prefix[2] : suffix![1])
  if (points.length < 2) return
  const field =
    prefix && /seed|semilla|种子|シード|시드/i.test(prefix[1])
      ? "seed"
      : prefix && /^cfg$/i.test(prefix[1])
        ? "cfg"
        : "steps"
  return { field, points }
}

// Parse complete phrases only. Never extract an edit from the middle of a prompt.
export function samplingRequest(text: string, graph: Graph, selected = ""): Sampling | undefined {
  const explicit = /^\/(compare|tune)\b/i.exec(text)
  const prefix = comparePrefix.exec(text)
  const suffix = !explicit && compareSuffix.test(text)
  const compare = explicit?.[1].toLowerCase() === "compare" || !!prefix || suffix
  let body = text.slice((explicit ?? prefix)?.[0].length ?? 0).trim()
  if (suffix) body = body.replace(compareSuffix, "").trim()
  if (compare && !explicit) body = body.replace(/[。.!！]$/, "").trim()
  const target = explicit
    ? /^#?(\d+(?::\d+)*)(?=\s|$)/.exec(body)
    : /^(?:节点\s*#?|#)(\d+(?::\d+)*)\s*/.exec(body)
  if (explicit && !target) return
  const ids = samplerIds(graph)
  if (!target && !compare && !selected && ids.length < 2) return
  body = body.slice(target?.[0].length ?? 0).replace(/^[，,\s]*(?:改成|改为|调整为|设置为|设为)?\s*/, "")
  const id = target?.[1] ?? (selected || (ids.length === 1 ? ids[0] : ""))
  if (compare) {
    const series = parseSeries(body)
    if (series) return { id, compare, values: {}, series }
  }
  const values: Sampling["values"] = {}
  while (body) {
    const item =
      /^(?:(采样步数|步数|steps?|ステップ数?|스텝|단계|pasos?|cfg|seed|种子|随机种子|シード|시드|semilla)\s*(?:=|:|：|改为|改成|设为|调整为)?\s*(\d+(?:\.\d+)?(?:e[-+]?\d+)?)|(\d+)\s*(?:步|steps?|ステップ|스텝|단계|pasos?))(?=$|[\s,，、。])/i.exec(
        body,
      )
    if (!item) return
    const field = /cfg/i.test(item[1])
      ? "cfg"
      : /seed|种子|シード|시드|semilla/i.test(item[1])
        ? "seed"
        : "steps"
    if (field in values) return
    values[field] = Number(item[2] ?? item[3])
    body = body.slice(item[0].length).replace(/^[\s,，、。]+/, "")
  }
  if (!Object.keys(values).length && !compare) return
  return { id, compare, values }
}

export function samplingCommand({ id, compare, values, series }: Sampling) {
  if (series) return "/compare " + id + " " + series.field + "=" + series.points.join(",")
  return [
    compare ? "/compare" : "/tune",
    id,
    ...samplingFields.filter((key) => values[key] !== undefined).map((key) => key + "=" + values[key]),
  ].join(" ")
}

type ComparisonRow = { value: number; sampler: string; output: string; reused: boolean }

export function planSampling(
  graph: Graph,
  { id, compare, values, series }: Sampling,
  language?: import("./language.ts").Language,
) {
  const say = translator(language)
  if (!numericId(id) || graph[id]?.class_type !== "KSampler")
    return { error: "请选择一个带数字编号的 K 采样器。" } as const
  const sampler = graph[id]

  if (
    series &&
    (!compare ||
      Object.keys(values).length ||
      series.points.length < 2 ||
      series.points.length > 6 ||
      new Set(series.points).size !== series.points.length)
  )
    return { error: "请输入 2–6 个不同的数值。" } as const
  const changed = series
    ? [series.field]
    : samplingFields.filter(
        (field) => values[field] !== undefined && values[field] !== sampler.inputs[field],
      )
  if (!changed.length) return { error: "请至少调整一项采样参数。" } as const
  for (const field of changed) {
    if (typeof sampler.inputs[field] !== "number")
      return { error: "参数已连接或缺失，请在画布上检查来源。" } as const
    for (const n of series?.points ?? [values[field]!]) {
      const valid =
        field === "steps"
          ? Number.isInteger(n) && n >= 1 && n <= 150
          : field === "cfg"
            ? Number.isFinite(n) && n >= 0 && n <= 30
            : Number.isSafeInteger(n) && n >= 0
      if (!valid) return { error: "步数需为 1–150 的整数，CFG 为 0–30，种子为非负安全整数。" } as const
    }
  }

  // Validate every value first, then build all branches in one private draft.
  const impact = traceImpact(graph, [id])
  const next = structuredClone(graph)
  const added: string[] = []
  const rows: ComparisonRow[] = []
  if (compare) {
    // Only duplicate the standard image path. Never duplicate plugin side effects.
    const decoders = impact.direct.filter((key) => {
      const node = graph[key],
        source = node.inputs.samples
      return node.class_type === "VAEDecode" && isLink(source) && source[0] === id && source[1] === 0
    })
    if (decoders.length !== 1) return { error: "对照分支需要采样器直接连接一个 VAE 解码节点。" } as const
    const imageOutput = Object.entries(graph).find(
      ([, node]) =>
        ["SaveImage", "PreviewImage"].includes(node.class_type) &&
        isLink(node.inputs.images) &&
        node.inputs.images[0] === decoders[0] &&
        node.inputs.images[1] === 0,
    )
    if (!imageOutput) return { error: "请先把原分支的解码节点直接连接到图像保存或预览节点。" } as const
    const originalOutput = imageOutput[0]
    const vae = graph[decoders[0]].inputs.vae
    if (!isLink(vae) || !Object.hasOwn(graph, vae[0]) || vae[1] < 0)
      return { error: "请先连接有效的 VAE。" } as const
    const { allocate } = indexInputs(graph)
    for (const value of series?.points ?? [undefined]) {
      if (series && value !== undefined && value === sampler.inputs[series.field]) {
        if (!numericId(originalOutput)) return { error: "请重新选择画布上的图像输出节点" } as const
        rows.push({ value, sampler: id, output: originalOutput, reused: true })
        continue
      }
      const branch = allocate(),
        decode = allocate(),
        output = allocate()
      added.push(branch, decode, output)
      const edited = structuredClone(sampler)
      if (series && value !== undefined) {
        edited.inputs[series.field] = value
        rows.push({ value, sampler: branch, output, reused: false })
      } else for (const key of changed) edited.inputs[key] = values[key]
      edited._meta = { title: say("对照采样 · #") + id }
      next[branch] = edited
      next[decode] = { class_type: "VAEDecode", inputs: { vae: [...vae], samples: [branch, 0] } }
      next[output] = {
        class_type: "SaveImage",
        inputs: { images: [decode, 0], filename_prefix: "ComfyUI-Agent-compare" },
        _meta: { title: say("对照输出 · #") + branch },
      }
    }
  } else for (const key of changed) next[id].inputs[key] = values[key]
  if (!fitsWorkflow(next)) return { error: "改动后超出工作流大小限制，请先精简工作流。" } as const
  return { graph: next, added, changed, impact, rows } as const
}
