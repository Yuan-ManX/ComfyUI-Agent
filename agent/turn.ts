import type { Operation } from "./contracts.ts"
import type { Config } from "../api/config.ts"
import { Problem } from "../api/errors.ts"
import { blocked, sensitive } from "./privacy.ts"

type Call = { id: string; type: "function"; function: { name: string; arguments: string } }
type Message =
  | { role: "system" | "user" | "assistant"; content: string; tool_calls?: Call[] }
  | { role: "tool"; tool_call_id: string; content: string }

const failed = () =>
  new Problem(
    502,
    "模型调用失败或超过轮次限制，未保存改动。请检查 LLM 地址、密钥和模型的流式工具调用能力。",
  )

// A provider can split a UTF-8 character, a tool argument or an event across reads.
async function* events(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder("utf-8", { fatal: true })
  let buffer = "",
    size = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 2_000_000) throw failed()
      buffer += decoder.decode(value, { stream: true })
      let boundary
      while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
        const event = buffer.slice(0, boundary.index)
        buffer = buffer.slice(boundary.index + boundary[0].length)
        const data = event
          .split(/\r?\n/)
          .filter((s) => s.startsWith("data:"))
          .map((s) => s.slice(5).trimStart())
          .join("\n")
        if (data.trim() === "[DONE]") return
        if (data) yield JSON.parse(data)
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function readTurn(response: Response, delta: (text: string) => void) {
  if (!response.ok || !response.body) throw failed()
  const calls: Call[] = []
  let text = ""
  for await (const event of events(response.body)) {
    if (event.error) throw failed()
    const choice = event.choices?.[0]
    if (!choice) continue
    const change = choice.delta
    if (typeof change?.content === "string" && change.content) {
      text += change.content
      delta(change.content)
    }
    for (const fragment of change?.tool_calls ?? []) {
      const index = fragment.index
      if (!Number.isInteger(index) || index < 0 || index >= 16) throw failed()
      const call = (calls[index] ??= { id: "", type: "function", function: { name: "", arguments: "" } })
      call.id += fragment.id ?? ""
      call.function.name += fragment.function?.name ?? ""
      call.function.arguments += fragment.function?.arguments ?? ""
    }
    // Never execute partial calls when the stream ends early or reaches the token limit.
    if (choice.finish_reason === "stop" && !calls.length && text.trim()) return { text, calls }
    if (choice.finish_reason === "tool_calls" && calls.length) {
      const seen = new Set<string>()
      for (const call of calls) {
        if (!call?.id || seen.has(call.id) || !call.function.name) throw failed()
        seen.add(call.id)
      }
      return { text, calls }
    }
    if (choice.finish_reason) throw failed()
  }
  throw failed()
}

export async function runModelTurn(
  cfg: Config,
  messages: Message[],
  operations: Operation[],
  signal: AbortSignal,
  delta: (s: string) => void,
  trace: (s: string) => void,
) {
  const tools = operations.map(({ name, description, parameters }) => ({
    type: "function",
    function: { name, description, parameters },
  }))
  const registry = new Map(operations.map((op) => [op.name, op]))
  let answer = ""
  for (let round = 0; round < 10; round++) {
    signal.throwIfAborted()
    const body = JSON.stringify({ model: cfg.model, stream: true, max_tokens: 8192, messages, tools })
    if (sensitive(body, cfg)) throw blocked()
    let turn
    try {
      const response = await fetch(cfg.base + "/chat/completions", {
        method: "POST",
        redirect: "error",
        signal,
        headers: {
          "content-type": "application/json",
          accept: "text/event-stream",
          authorization: "Bearer " + cfg.key,
          "user-agent": "ComfyUI-Agent",
        },
        body,
      })
      turn = await readTurn(response, delta)
    } catch {
      signal.throwIfAborted()
      throw failed()
    }
    signal.throwIfAborted()
    answer += turn.text
    if (!turn.calls.length) return answer
    if (round === 9) throw failed()
    // Validate the entire batch first. Tools then see each other's edits on one draft.
    const batch = turn.calls.map((call) => {
      const op = registry.get(call.function.name)
      if (!op) throw failed()
      return { op, run: op.prepare(parseArguments(call.function.arguments)), call }
    })
    messages.push({ role: "assistant", content: turn.text, tool_calls: turn.calls })
    for (const { op, run, call } of batch) {
      signal.throwIfAborted()
      trace(op.label)
      let content
      try {
        content = await run()
      } catch (error) {
        if (error instanceof Problem && error.statusCode === 400) throw error
        throw failed()
      }
      if (sensitive(content, cfg)) throw blocked()
      messages.push({ role: "tool", tool_call_id: call.id, content })
    }
  }
  throw failed()
}

function parseArguments(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    throw failed()
  }
}
