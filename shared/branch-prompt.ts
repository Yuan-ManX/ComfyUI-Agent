import { isLink, type Graph } from "./types.ts"
import { fitsWorkflow, indexInputs } from "./graph.ts"
import { traceImpact } from "./impact.ts"
import { isImageOutput, outputId } from "./branches.ts"

export type PromptSide = "positive" | "negative"
export type BranchEdit = { output: string; side: PromptSide; text: string }
export const branchCommand = ({ output, side, text }: BranchEdit) =>
  (side === "negative" ? "/negative " : "/prompt ") + output + " " + text.trim()

// The output ID is mandatory. Never infer a write target from the current viewport.
export function branchRequest(input: string): BranchEdit | undefined {
  const slash = /^\/(prompt|negative)\s+#?(\d+(?::\d+)*)(?:\s+([\s\S]*))?$/i.exec(input)
  if (slash)
    return {
      output: slash[2],
      side: slash[1].toLowerCase() === "negative" ? "negative" : "positive",
      text: slash[3]?.trim() ?? "",
    }
  const match =
    /^(?:只改|仅修改|修改|只修改|仅改)?(?:输出|出力|출력|output|salida)\s*#?(\d+(?::\d+)*)\s*(?:的|の|의)?\s*(负向提示词|正向提示词|提示词|negative prompt|prompt negativo|prompt|ネガティブプロンプト|プロンプト|네거티브 프롬프트|프롬프트)\s*(?:[:：]|改为|改成|设为)\s*([\s\S]*)$/i.exec(
      input,
    )
  if (match)
    return {
      output: match[1],
      side: /负向|negative|negativo|ネガティブ|네거티브/i.test(match[2]) ? "negative" : "positive",
      text: match[3].trim(),
    }
}

export function promptPath(graph: Graph, output: string, side: PromptSide) {
  if (!isImageOutput(output, graph[output]?.class_type)) return
  const path = [output]
  for (const [input, type] of [
    ["images", "VAEDecode"],
    ["samples", "KSampler"],
    [side, "CLIPTextEncode"],
  ]) {
    const edge = graph[path.at(-1)!].inputs[input]
    if (!isLink(edge) || edge[1] !== 0 || !outputId.test(edge[0]) || graph[edge[0]]?.class_type !== type)
      return
    path.push(edge[0])
  }
  const text = graph[path[3]].inputs.text
  if (typeof text === "string") return { path, text }
}

// Walk from the output towards the prompt. After the first fan-out every upstream
// node on this path is shared, even if it only has one immediate consumer.
export function planBranchPrompt(graph: Graph, { output, side, text }: BranchEdit) {
  const source = promptPath(graph, output, side)
  if (!source) return { error: "这条输出没有可直接编辑的标准提示词路径。" } as const
  if (!text.trim() || text.trim() === source.text) return { error: "请先修改提示词。" } as const
  const { uses, allocate } = indexInputs(graph)
  if (uses(output)) return { error: "该输出仍被其他节点使用，无法单独修改。" } as const
  const next = structuredClone(graph)
  const path = [output]
  const copies: { from: string; to: string }[] = []
  const ports = ["images", "samples", side]
  for (const [i, port] of ports.entries()) {
    const from = source.path[i + 1]
    if (copies.length || uses(from) > 1) {
      const to = allocate()
      next[to] = structuredClone(graph[from])
      next[path[i]].inputs[port] = [to, 0]
      copies.push({ from, to })
      path.push(to)
    } else path.push(from)
  }
  next[path[3]].inputs.text = text.trim()
  if (!fitsWorkflow(next)) return { error: "改动后超出工作流大小限制，请先精简工作流。" } as const
  // The new encoder must reach only this sampler, decoder and output.
  const affected = traceImpact(next, [path[3]])
  if (affected.downstream.length !== 3 || affected.ends.length !== 1 || affected.ends[0] !== output)
    return { error: "该输出仍被其他节点使用，无法单独修改。" } as const
  return { graph: next, path, copies } as const
}
