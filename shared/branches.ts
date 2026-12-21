import type { Graph } from "./types.ts"
import { connections } from "./impact.ts"

export const outputQuery = (text: string) =>
  /^(?:\/outputs|查看输出分支|哪些输出有变化|查看分支变化|list outputs|出力一覧|出力の変更を確認|출력 목록|변경된 출력|ver salidas|listar salidas)[?？]?$/i.test(
    text.trim(),
  )

export type RunScope = "all" | "changed" | string[]
export type OutputBranch = {
  id: string
  kind: "SaveImage" | "PreviewImage"
  nodes: string[]
  changed: string[]
}

export const outputId = /^\d+(?::\d+)*$/
export function isImageOutput(id: string, kind: string): kind is OutputBranch["kind"] {
  return (kind === "SaveImage" || kind === "PreviewImage") && outputId.test(id)
}

// Compare executable inputs only. Moving a card or renaming it cannot change a render.
function sameInputs(a: Graph[string], b: Graph[string]) {
  if (a.class_type !== b.class_type) return false
  const keys = Object.keys(a.inputs)
  return (
    keys.length === Object.keys(b.inputs).length &&
    keys.every(
      (k) => Object.hasOwn(b.inputs, k) && JSON.stringify(a.inputs[k]) === JSON.stringify(b.inputs[k]),
    )
  )
}

// A reverse index is built once per snapshot. Missing links stay in the selected
// node's inputs so the normal validator can describe the problem before submission.
export function outputBranches(graph: Graph, before?: Graph) {
  const parents = connections(graph, "upstream")
  const changed = new Set<string>()
  const outputs: OutputBranch[] = []
  for (const [id, node] of Object.entries(graph)) {
    if (before && (!Object.hasOwn(before, id) || !sameInputs(node, before[id]))) changed.add(id)
    const kind = node.class_type
    if (isImageOutput(id, kind)) {
      outputs.push({ id, kind, nodes: [], changed: [] })
    }
  }
  for (const output of outputs) {
    const visit = new Set([output.id])
    for (const id of visit) {
      for (const src of parents.get(id) ?? []) visit.add(src)
    }
    output.nodes = [...visit]
    output.changed = output.nodes.filter((id) => changed.has(id))
  }
  return outputs
}

export function selectOutputs(graph: Graph, targets: string[], branches = outputBranches(graph)) {
  const selected = new Set(targets)
  const paths = branches.filter((b) => selected.has(b.id))
  if (!targets.length || selected.size !== targets.length || paths.length !== targets.length) return
  const nodes = new Set<string>(),
    shared = new Set<string>()
  for (const branch of paths) {
    for (const id of branch.nodes) {
      if (nodes.has(id)) shared.add(id)
      nodes.add(id)
    }
  }
  return {
    graph: Object.fromEntries(Object.entries(graph).filter(([id]) => nodes.has(id))),
    shared,
    skipped: Object.keys(graph).length - nodes.size,
  }
}
