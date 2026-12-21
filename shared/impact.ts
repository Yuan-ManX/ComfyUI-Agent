import { isLink, type Graph } from "./types.ts"

export function impactNode(text: string) {
  if (/^\/impact\b/i.test(text)) return /^\/impact\s+#?(\d+(?::\d+)*)$/i.exec(text)?.[1] ?? ""
  return /^(?:修改|改动|调整)?(?:节点\s*#?|#)\s*(\d+)\s*(?:会)?影响(?:哪些|什么|范围)(?:节点|输出|下游节点)?[?？。]?$/.exec(
    text,
  )?.[1]
}

// Both impact tracing and output planning follow the same valid connections.
export function connections(graph: Graph, direction: "upstream" | "downstream") {
  const edges = new Map<string, Set<string>>()
  for (const [id, node] of Object.entries(graph)) {
    for (const input of Object.values(node.inputs)) {
      if (!isLink(input) || input[1] < 0 || !Object.hasOwn(graph, input[0])) continue
      const [from, to] = direction === "upstream" ? [id, input[0]] : [input[0], id]
      const targets = edges.get(from) ?? new Set<string>()
      targets.add(to)
      edges.set(from, targets)
    }
  }
  return edges
}

// Only follow graph edges. Never include widget values or file names in a trace.
export function traceImpact(graph: Graph, origins: string[]) {
  const edges = connections(graph, "downstream")
  const seen = new Set(origins.filter((id) => Object.hasOwn(graph, id)))
  const queue = [...seen]
  const roots = queue.length
  const direct: string[] = []
  const ends: string[] = []
  for (let index = 0; index < queue.length; index++) {
    const targets = edges.get(queue[index])
    if (!targets && index >= roots) ends.push(queue[index])
    for (const id of targets ?? []) {
      if (seen.has(id)) continue
      seen.add(id)
      if (index < roots) direct.push(id)
      queue.push(id)
    }
  }
  return { direct, downstream: queue.slice(roots), ends }
}
