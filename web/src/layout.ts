import { type Edge, type Node } from "@xyflow/react"
import { isLink, type Graph } from "../../shared/types"
import { portColor, outputs, type Preview } from "./graph-node"

const standard: Record<string, [number, number]> = {
  "1": [0, 170],
  "2": [300, 0],
  "3": [300, 225],
  "4": [300, 437],
  "5": [610, 109],
  "6": [922, 10],
  "7": [922, 200],
}
const portrait: Record<string, [number, number]> = {
  "1": [0, 12],
  "2": [320, 0],
  "3": [320, 220],
  "4": [0, 222],
  "5": [0, 452],
  "6": [320, 453],
  "7": [320, 599],
}
const basic = [
  "CheckpointLoaderSimple",
  "CLIPTextEncode",
  "CLIPTextEncode",
  "EmptyLatentImage",
  "KSampler",
  "VAEDecode",
  "SaveImage",
]
export function layout(
  graph: Graph,
  preview?: Preview,
  definitions?: ReadonlyMap<string, { output?: string[] }>,
  compact = false,
) {
  const nodes: Node[] = [],
    edges: Edge[] = []
  const depth = new Map<string, number>(),
    rows: number[] = []
  const ports = new Map<string, string[]>()
  const counts = new Map<string, number>()
  const template =
    Object.keys(graph).length === 7 && basic.every((name, i) => graph[i + 1]?.class_type === name)
  for (const n of Object.values(graph))
    for (const v of Object.values(n.inputs)) {
      if (isLink(v)) counts.set(v[0], Math.max(counts.get(v[0]) || 0, v[1] + 1))
    }
  function column(id: string): number {
    if (depth.has(id)) return depth.get(id)!
    depth.set(id, 0)
    const x = Object.values(graph[id].inputs)
      .filter(isLink)
      .reduce((a, [src]) => (Object.hasOwn(graph, src) ? Math.max(a, column(src) + 1) : a), 0)
    depth.set(id, x)
    return x
  }
  for (const [id, n] of Object.entries(graph))
    ports.set(id, outputs(n.class_type, counts.get(id), definitions?.get(n.class_type)?.output))
  for (const [id, n] of Object.entries(graph)) {
    const links: Record<string, string> = Object.create(null)
    const x = column(id)
    for (const [key, value] of Object.entries(n.inputs)) {
      if (value === null) links[key] = ""
      if (!isLink(value)) continue
      const [src, slot] = value
      links[key] = ports.get(src)?.[slot] || ""
      if (!ports.has(src) || !links[key]) continue
      edges.push({
        id: JSON.stringify([id, key]),
        source: src,
        target: id,
        sourceHandle: String(slot),
        targetHandle: key,
        style: { stroke: portColor(links[key]), strokeWidth: 2.3 },
        ...(template && !compact && src === "1" && id === "6" ? { type: "bridge" } : {}),
      })
    }
    const height =
      140 +
      Math.max(ports.get(id)!.length, Object.keys(links).length) * 26 +
      Math.min(9, Object.keys(n.inputs).length) * 31 +
      (n.inputs.text ? 90 : 0)
    const [left, top] = template ? (compact ? portrait : standard)[id] : [x * 321, rows[x] || 0]
    rows[x] = top + height
    nodes.push({
      id,
      type: "block",
      position: { x: left, y: top },
      data: {
        item: n,
        links,
        ports: ports.get(id),
        preview: ["SaveImage", "PreviewImage"].includes(n.class_type) ? preview : undefined,
      },
    })
  }
  return { nodes, edges }
}
