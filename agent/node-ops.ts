import { isLink, type Graph } from "../shared/types.ts"
import { key, graph } from "../api/schema.ts"
import { Problem } from "../api/errors.ts"

type Operation =
  | { kind: "add"; id: string; type: string; inputs: unknown }
  | { kind: "remove"; id: string }
  | { kind: "set"; id: string; field: string; value: unknown }
export function editNode(input: Graph, op: Operation) {
  const copy = structuredClone(input)
  const id = key.parse(op.id)
  if (op.kind === "add") {
    if (Object.hasOwn(copy, id)) throw new Problem(422, "节点编号已存在")
    return graph.parse({ ...copy, [id]: { class_type: op.type, inputs: op.inputs } })
  }
  if (!Object.hasOwn(copy, id)) throw new Problem(422, "节点不存在")
  if (op.kind === "remove") {
    if (Object.keys(copy).length === 1) throw new Problem(422, "至少保留一个节点")
    delete copy[id]
    for (const n of Object.values(copy))
      for (const [k, v] of Object.entries(n.inputs)) {
        if (isLink(v) && v[0] === id) n.inputs[k] = null
      }
  } else {
    const v = op.value
    if (isLink(v) && (v[0] === id || v[1] < 0 || !Object.hasOwn(copy, v[0])))
      throw new Problem(422, "请检查来源节点与输出序号")
    copy[id].inputs[key.parse(op.field)] = v
  }
  return graph.parse(copy)
}
export function command(g: Graph, text: string) {
  const match = text.match(/^\/(set|connect|remove|add)\s+(\S+)(?:\s+(\S+)\s+([\s\S]+))?$/)
  if (match) {
    const [, action, id, field, raw] = match
    if (action === "remove" && !field) return editNode(g, { kind: "remove", id })
    if (action === "connect" && /^\d+$/.test(field)) {
      const target = raw.match(/^(\S+)\s+(\S+)$/)
      if (target)
        return editNode(g, { kind: "set", id: target[1], field: target[2], value: [id, Number(field)] })
    }
    if (raw && (action === "set" || action === "add")) {
      let value: unknown
      try {
        value = JSON.parse(raw)
      } catch {
        throw new Problem(400, "请使用 JSON 值，字符串需要双引号")
      }
      return editNode(
        g,
        action === "set"
          ? { kind: "set", id, field, value }
          : { kind: "add", id, type: field, inputs: value },
      )
    }
  }
  throw new Problem(
    400,
    '命令示例：/set 5 steps 30、/add 8 PreviewImage {"images":["6",0]}、/connect 6 0 8 images、/remove 8',
  )
}
