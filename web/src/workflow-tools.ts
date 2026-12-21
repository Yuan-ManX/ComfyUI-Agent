import { branchRequest } from "../../shared/branch-prompt.ts"
import { tr } from "./i18n.ts"
import { samplingRequest, samplingFields } from "../../shared/sampling.ts"
import { traceImpact } from "../../shared/impact.ts"
import { isLink, type Graph } from "../../shared/types"

const fields: Record<string, string> = {
  steps: "采样步数",
  cfg: "提示词引导",
  seed: "随机种子",
  width: "宽度",
  height: "高度",
  batch_size: "批量",
  text: "提示词",
  denoise: "降噪强度",
  sampler_name: "采样器",
  scheduler: "调度器",
  color: "颜色",
  noise_seed: "噪声种子",
  strength: "强度",
}
export const fieldLabel = (key: string) => (Object.hasOwn(fields, key) ? tr(fields[key]) : key)

// Keep local filenames, plugin settings and credentials out of chat history.
export function editableFields(node: Graph[string]) {
  return Object.keys(fields).filter((key) => {
    const value = node.inputs[key]
    return (
      typeof value === "number" || (typeof value === "string" && JSON.stringify(value).length < 11600)
    )
  })
}

export type Edits = Record<string, string>

export function tunableInputs(graph: Graph) {
  return Object.entries(graph)
    .flatMap(([id, node]) => {
      if (!/^\d+(?::\d+)*$/.test(id)) return []
      const fields = editableFields(node).filter((field) => {
        const value = node.inputs[field]
        return (
          Number.isFinite(value) ||
          (field === "text" && node.class_type === "CLIPTextEncode" && typeof value === "string")
        )
      })
      return fields.length ? [{ id, fields }] : []
    })
    .sort(
      (a, b) =>
        Number(b.fields.includes("steps")) - Number(a.fields.includes("steps")) ||
        Number(b.fields.includes("width")) - Number(a.fields.includes("width")),
    )
}

function validNumber(field: string, n: number) {
  if (!Number.isFinite(n)) return false
  switch (field) {
    case "cfg":
      return n >= 0 && n <= 30
    case "denoise":
      return n >= 0 && n <= 1
    case "steps":
      return Number.isInteger(n) && n >= 1 && n <= 150
    case "seed":
    case "noise_seed":
      return Number.isSafeInteger(n) && n >= 0
    case "color":
      return Number.isInteger(n) && n >= 0 && n <= 0xffffff
    case "width":
    case "height":
    case "batch_size":
      return Number.isSafeInteger(n) && n > 0
    default:
      return true
  }
}

export function tuningPlan(graph: Graph, edits: Edits) {
  const allowed = new Map(tunableInputs(graph).map((node) => [node.id, node.fields]))
  const changes: { id: string; field: string; original: string | number; value: string | number }[] = []
  let problem = ""
  for (const [key, raw] of Object.entries(edits)) {
    const [id, field] = key.split(".")
    if (key !== id + "." + field || !allowed.get(id)?.includes(field)) {
      problem = tr("参数已变化，请重新打开调参面板")
      continue
    }
    const original = graph[id].inputs[field] as string | number
    const value = typeof original === "number" ? (raw.trim() ? Number(raw) : NaN) : raw
    if (value === original) continue
    if (typeof value === "number" && !validNumber(field, value))
      problem ||= "#" + id + " " + fieldLabel(field) + tr(" 的数值无效")
    changes.push({ id, field, original, value })
  }
  if (changes.length > 50) problem = tr("一次最多修改 50 个参数")
  const command =
    "/batch " +
    JSON.stringify(
      changes.map(({ id, field, value }) => "/set " + id + " " + field + " " + JSON.stringify(value)),
    )
  if (command.length > 12000) problem = tr("修改内容过长，请缩短提示词或分次提交")
  const affected = changes.length
    ? traceImpact(
        graph,
        changes.map((c) => c.id),
      ).downstream
    : []
  return { changes, problem, affected, command: problem || !changes.length ? "" : command }
}

export function changeSummary(before: Graph, after: Graph) {
  const changes: { id: string; label: string; detail: string; restore?: string }[] = []
  for (const id of new Set([...Object.keys(after), ...Object.keys(before)])) {
    const old = before[id],
      next = after[id]
    if (!old || !next || next.class_type !== old.class_type) {
      changes.push({
        id,
        label: (next || old).class_type,
        detail: !old ? tr("新增节点") : !next ? tr("移除节点") : tr("替换节点"),
      })
      continue
    }
    for (const field of new Set([...Object.keys(next.inputs), ...Object.keys(old.inputs)])) {
      const a = old.inputs[field],
        b = next.inputs[field]
      if (JSON.stringify(a) === JSON.stringify(b)) continue
      const port = (v: unknown) =>
        !isLink(v) ? tr("未连接") : /^\d+$/.test(v[0]) ? "#" + v[0] + " [" + v[1] + "]" : tr("已连接")
      const detail =
        isLink(a) || isLink(b)
          ? port(a) + " → " + port(b)
          : typeof a === "number" && typeof b === "number" && Object.hasOwn(fields, field)
            ? a + " → " + b
            : a === undefined
              ? tr("新增输入")
              : b === undefined
                ? tr("移除输入")
                : tr("已修改")
      const restore =
        typeof a === "number" &&
        typeof b === "number" &&
        Number.isFinite(a) &&
        Object.hasOwn(fields, field) &&
        /^\d+(?::\d+)*$/.test(id)
          ? "/set " + id + " " + field + " " + a
          : undefined
      changes.push({ id, label: fieldLabel(field), detail, restore })
    }
  }
  return changes
}

export function instructionLabel(value: string) {
  const edit = branchRequest(value)
  if (edit)
    return (
      tr("输出 #") + edit.output + " · " + tr(edit.side === "positive" ? "正向提示词" : "负向提示词")
    )
  if (value === "新对话") return tr(value)
  if (/^\/batch\b/.test(value)) {
    const size = /^\/batch \["\/set (\d+(?::\d+)*) width (\d+)","\/set \1 height (\d+)"\]$/.exec(value)
    return size ? "#" + size[1] + tr("　画面尺寸 → ") + size[2] + " × " + size[3] : tr("批量修改工作流")
  }
  if (/^\/(compare|tune)\b/.test(value)) {
    const request = samplingRequest(value, {})
    if (request?.series)
      return (
        tr("多组对照") +
        " #" +
        request.id +
        "　" +
        (request.series.field === "cfg" ? "CFG" : fieldLabel(request.series.field)) +
        " " +
        request.series.points.join(" / ")
      )
    if (request)
      return (
        (request.compare ? tr("新增对照分支") : tr("修改采样器")) +
        " #" +
        request.id +
        "　" +
        samplingFields
          .filter((key) => request.values[key] !== undefined)
          .map((key) => (key === "cfg" ? "CFG" : fieldLabel(key)) + " " + request.values[key])
          .join("，")
      )
  }
  const match = /^\/set (\S+) (\w+) (.+)$/.exec(value)
  if (!match || !Object.hasOwn(fields, match[2])) return value
  const numeric = /^-?\d+(?:\.\d+)?$/.test(match[3])
  return "#" + match[1] + tr("　修改") + " " + fieldLabel(match[2]) + (numeric ? " → " + match[3] : "")
}
