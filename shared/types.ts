export type Graph = Record<
  string,
  {
    class_type: string
    inputs: Record<string, unknown>
    _meta?: { title?: string }
  }
>
export type Options = {
  mode: "agent" | "inspect"
  width?: number
  height?: number
  checkpoint?: string
  steps?: number
  cfg?: number
  seed?: number
  negative?: string
  image?: string
}
export type Turn = {
  language?: import("./language.ts").Language
  selected?: string
  initialGraph?: Graph
  text: string
  options: Options
  revision: number
}
export type Line = { role: "user" | "assistant"; text: string; tools: string[]; created: number }
export type Summary = { id: string; title: string; revision: number; updated: number }
export type Session = Summary & { graph: Graph; messages: Line[] }
export type Version = { revision: number; created: number; label: string }
export type Asset = { nodeId?: string; filename: string; subfolder: string; type: "output" | "temp" }
export type Job = {
  id: string
  session: string
  title: string
  revision: number
  created: number
  status: "pending" | "running" | "success" | "error" | "cancelled"
  error: string
  assets: Asset[]
  targets?: string[]
}
export type EnginePhase = "source" | "dependencies" | "starting" | "ready" | "failed"
export const engineLabels: Record<EnginePhase, string> = {
  source: "准备内置引擎",
  dependencies: "安装引擎依赖",
  starting: "引擎启动中",
  ready: "内置引擎就绪",
  failed: "引擎启动失败",
}
export type Status = {
  resources?: boolean
  phase: EnginePhase
  version: string
  online: boolean
  model: string | null
}
export type Event =
  | { type: "draft"; graph: Graph }
  | { type: "delta" | "tool" | "error"; value: string }
  | { type: "done"; session: Session; action?: import("./controls.ts").Action }
export const activeJob = (j: Job) => j.status === "pending" || j.status === "running"
export function isLink(input: unknown): input is [string, number] {
  return (
    Array.isArray(input) &&
    input.length === 2 &&
    typeof input[0] === "string" &&
    Number.isInteger(input[1])
  )
}

export function withoutNode(graph: Graph, id: string): Graph {
  const next = structuredClone(graph)
  delete next[id]
  for (const node of Object.values(next)) {
    for (const [field, value] of Object.entries(node.inputs)) {
      if (isLink(value) && value[0] === id) node.inputs[field] = null
    }
  }
  return next
}

export const modelFolders = [
  "checkpoints",
  "loras",
  "vae",
  "diffusion_models",
  "text_encoders",
  "controlnet",
  "upscale_models",
  "embeddings",
  "clip_vision",
] as const
export type Resource = {
  name: string
  kind: (typeof modelFolders)[number] | "custom_nodes"
  state: "installed" | "disabled" | "inbox"
  dependencies: boolean
}

export type RepairChoice = { node: string; field: string; source: string; slot: number }
export type RepairPort = {
  node: string
  field: string
  kind: string
  reason: "missing" | "dangling" | "slot" | "type"
  sources: { source: string; slot: number; type: string; previous: boolean }[]
  total: number
  suggested?: number
  outputs: string[]
}
export type RepairReport = { ports: RepairPort[]; truncated: boolean }
