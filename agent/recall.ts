import { fitsWorkflow, indexInputs, nodeIdPattern } from "../shared/graph.ts"
import { isImageOutput, sameInputs } from "../shared/branches.ts"
import { isLink, type Graph, type RecallPreview } from "../shared/types.ts"
import type { Catalog } from "./workflow.ts"

// Resolve links from the historical snapshot only. A missing source must never
// bind to a coincidentally matching ID on the live canvas.
export function planRecall(current: Graph, source: Graph, output: string, catalog?: Catalog) {
  const invalid = { graph: undefined, error: "无法找回此分支，请检查历史版本的输出与连线。" } as const
  if (!isImageOutput(output, source[output]?.class_type) || !isLink(source[output].inputs.images))
    return invalid
  const next = { ...current }
  const { allocate } = indexInputs(current)
  const assigned = new Set<string>()
  const resolved = new Map<string, string>()
  const visiting = new Set<string>()
  const nodes: RecallPreview["nodes"] = []
  const candidates = new Map<string, string[]>()
  for (const [id, node] of Object.entries(current)) {
    if (!nodeIdPattern.test(id)) continue
    const list = candidates.get(node.class_type) ?? []
    list.push(id)
    candidates.set(node.class_type, list)
  }

  function visit(from: string): string | undefined {
    if (resolved.has(from)) return resolved.get(from)
    if (!nodeIdPattern.test(from) || !Object.hasOwn(source, from) || visiting.has(from)) return
    const original = source[from]
    const type = original.class_type
    if (from !== output && (isImageOutput(from, type) || catalog?.[type]?.output_node)) return
    visiting.add(from)
    const node = structuredClone(original)
    for (const [field, input] of Object.entries(node.inputs)) {
      if (!isLink(input)) continue
      const parent = visit(input[0])
      if (!parent || input[1] < 0) return
      node.inputs[field] = [parent, input[1]]
    }
    visiting.delete(from)
    // Compare after remapping every parent. Identical sampler settings alone
    // do not make two samplers interchangeable when their prompts differ.
    const match = (id: string) =>
      !assigned.has(id) && Object.hasOwn(current, id) && sameInputs(current[id], node)
    const existing = match(from) ? from : candidates.get(type)?.find(match)
    const to = existing ?? allocate()
    if (!existing) next[to] = node
    assigned.add(to)
    resolved.set(from, to)
    nodes.push({ from, to, type, reused: !!existing })
    return to
  }
  const target = visit(output)
  if (!target) return invalid
  if (!fitsWorkflow(next)) return { error: "改动后超出工作流大小限制，请先精简工作流。" } as const
  return { graph: next, target, nodes } as const
}
