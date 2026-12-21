import { fitsWorkflow, indexInputs } from "../shared/graph.ts"
import { outputId } from "../shared/branches.ts"
import { traceImpact } from "../shared/impact.ts"
import {
  isLink,
  type Graph,
  type RepairChoice,
  type RepairPort,
  type RepairReport,
} from "../shared/types.ts"
import { inspect, type Catalog } from "./workflow.ts"

const scalar = new Set(["STRING", "INT", "BOOLEAN", "FLOAT", "COMBO", "*"])
const portName = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

// Only typed sockets with a known definition can be repaired. Never guess widget values.
function* brokenInputs(graph: Graph, catalog: Catalog) {
  for (const [node, { class_type, inputs }] of Object.entries(graph)) {
    if (!outputId.test(node) || !Object.hasOwn(catalog, class_type)) continue
    const { required = {}, optional = {} } = catalog[class_type].input
    for (const [field, [kind]] of Object.entries({ ...optional, ...required })) {
      if (
        !portName.test(field) ||
        typeof kind !== "string" ||
        kind.length > 100 ||
        !kind.split(",").every((t) => portName.test(t) && !scalar.has(t))
      )
        continue
      const value = Object.hasOwn(inputs, field) ? inputs[field] : undefined
      let reason: RepairPort["reason"]
      if (value === null || (value === undefined && Object.hasOwn(required, field))) reason = "missing"
      else if (isLink(value)) {
        const [id, slot] = value
        if (!Object.hasOwn(graph, id)) reason = "dangling"
        else {
          const ports = catalog[graph[id].class_type]?.output
          if (!ports) continue
          if (slot < 0 || slot >= ports.length) reason = "slot"
          else if (ports[slot] !== "*" && !kind.split(",").includes(ports[slot])) reason = "type"
          else continue
        }
      } else continue
      yield { node, field, kind, reason }
    }
  }
}

export function hasBrokenInput(graph: Graph, catalog: Catalog) {
  return !brokenInputs(graph, catalog).next().done
}

export function planRepairs(graph: Graph, catalog: Catalog, previous?: Graph): RepairReport {
  const ports: RepairPort[] = []
  let truncated = false
  const entries = Object.entries(graph).filter(([id]) => outputId.test(id))
  const outputs = entries.filter(([, n]) => catalog[n.class_type]?.output_node).map(([id]) => id)
  for (const problem of brokenInputs(graph, catalog)) {
    if (ports.length === 50) {
      truncated = true
      break
    }
    const { node, field, kind } = problem
    const excluded = new Set([node, ...traceImpact(graph, [node]).downstream])
    const old =
      previous?.[node]?.class_type === graph[node].class_type ? previous[node].inputs[field] : undefined
    const sources: RepairPort["sources"] = []
    const accepted = kind.split(",")
    for (const [source, n] of entries) {
      if (excluded.has(source)) continue
      catalog[n.class_type]?.output?.forEach((type, slot) => {
        if (!accepted.includes(type)) return
        const prior =
          isLink(old) &&
          old[0] === source &&
          old[1] === slot &&
          previous?.[source]?.class_type === n.class_type
        sources.push({ source, slot, type, previous: prior })
      })
    }
    sources.sort((a, b) => Number(b.previous) - Number(a.previous))
    const first = sources[0]
    const used =
      first &&
      Object.values(graph[node].inputs).some(
        (v) => isLink(v) && v[0] === first.source && v[1] === first.slot,
      )
    ports.push({
      ...problem,
      outputs: outputs.filter((id) => excluded.has(id)),
      total: sources.length,
      sources: sources.slice(0, 50),
      suggested: first?.previous || (sources.length === 1 && !used) ? 0 : undefined,
    })
  }
  // One available output for two missing inputs (e.g. positive and negative) is ambiguous.
  for (const p of ports) {
    if (p.suggested === undefined || p.sources[0].previous) continue
    if (truncated) {
      p.suggested = undefined
      continue
    }
    if (
      ports.some(
        (q) =>
          q !== p &&
          q.node === p.node &&
          q.sources.some((s) => s.source === p.sources[0].source && s.slot === p.sources[0].slot),
      )
    )
      p.suggested = undefined
  }
  return { ports, truncated }
}

export function applyRepairs(graph: Graph, catalog: Catalog, choices: RepairChoice[], previous?: Graph) {
  const { ports } = planRepairs(graph, catalog, previous)
  const draft = structuredClone(graph)
  const used = new Set<RepairPort>()
  for (const { node, field, source, slot } of choices) {
    const port = ports.find((p) => p.node === node && p.field === field)
    if (!port || used.has(port) || !port.sources.some((s) => s.source === source && s.slot === slot))
      return
    used.add(port)
    draft[node].inputs[field] = [source, slot]
  }
  // Two independently valid suggestions may form a cycle when applied together.
  if (choices.some(({ node, source }) => traceImpact(draft, [node]).downstream.includes(source))) return
  const before = new Set(inspect(graph, catalog))
  const issues = inspect(draft, catalog)
  if (issues.length >= before.size || issues.some((issue) => !before.has(issue))) return
  return { draft, remaining: issues.length }
}

// Expose topology for a single target without serializing prompt text or widget data.
export function incoming(graph: Graph, catalog: Catalog, node: string) {
  if (!outputId.test(node) || !Object.hasOwn(graph, node)) return []
  const target = graph[node]
  const specs = catalog[target.class_type]?.input
  return Object.entries(target.inputs).flatMap(([field, link]) => {
    if (!portName.test(field) || !isLink(link) || !outputId.test(link[0])) return []
    const [source, slot] = link
    const type = catalog[graph[source]?.class_type]?.output?.[slot]
    const kind = (specs?.required?.[field] ?? specs?.optional?.[field])?.[0]
    if (
      !type ||
      !portName.test(type) ||
      scalar.has(type) ||
      typeof kind !== "string" ||
      !kind.split(",").includes(type)
    )
      return []
    return [{ field, source, slot, type }]
  })
}

// An inline transform must have one unambiguous route and require no asset or prompt.
function transform(info: Catalog[string], type: string) {
  if (info.output_node || !info.output || info.output.filter((t) => t === type).length !== 1) return
  let input: string | undefined
  const values: Record<string, unknown> = Object.create(null)
  for (const [field, [kind, rules]] of Object.entries(info.input.required ?? {})) {
    if (typeof kind === "string" && kind.split(",").includes(type)) {
      if (input || !portName.test(field)) return
      input = field
    } else {
      const value = rules?.default
      if (!(
        (kind === "INT" && Number.isSafeInteger(value)) ||
        (kind === "FLOAT" && Number.isFinite(value)) ||
        (kind === "BOOLEAN" && typeof value === "boolean")
      ))
        return
      values[field] = value
    }
  }
  if (input) return { input, slot: info.output.indexOf(type), values }
}

export function inlineClasses(catalog: Catalog, type: string) {
  return Object.keys(catalog).filter((name) => className.test(name) && transform(catalog[name], type))
}

const className = /^[A-Za-z_][\w.:-]{0,159}$/
export function insertTransform(
  graph: Graph,
  catalog: Catalog,
  node: string,
  field: string,
  name: string,
) {
  const edge = incoming(graph, catalog, node).find((e) => e.field === field)
  if (!edge || !className.test(name) || !Object.hasOwn(catalog, name)) return
  const route = transform(catalog[name], edge.type)
  if (!route || traceImpact(graph, [node]).downstream.includes(edge.source) || node === edge.source)
    return
  const id = indexInputs(graph).allocate()
  const draft = structuredClone(graph)
  draft[id] = { class_type: name, inputs: { ...route.values, [route.input]: [edge.source, edge.slot] } }
  draft[node].inputs[field] = [id, route.slot]
  const before = new Set(inspect(graph, catalog))
  if (!fitsWorkflow(draft) || inspect(draft, catalog).some((s) => !before.has(s))) return
  return { draft, id, source: edge.source }
}
