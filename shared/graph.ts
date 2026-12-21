import { isLink, type Graph } from "./types.ts"

export function fitsWorkflow(graph: Graph) {
  const size = Object.keys(graph).length
  return size > 0 && size <= 500 && JSON.stringify(graph).length <= 500000
}

// Count input ports, not just consumers. One sampler may use one encoder twice.
// Reserve dangling sources as well, so an insertion cannot silently repair a link.
export function indexInputs(graph: Graph) {
  const uses = new Map<string, number>()
  for (const node of Object.values(graph)) {
    for (const value of Object.values(node.inputs)) {
      if (isLink(value)) uses.set(value[0], (uses.get(value[0]) ?? 0) + 1)
    }
  }
  let cursor = 1
  return {
    uses: (id: string) => uses.get(id) ?? 0,
    allocate() {
      while (Object.hasOwn(graph, cursor) || uses.has(String(cursor))) cursor++
      return String(cursor++)
    },
  }
}
