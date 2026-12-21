import { tr, validationIssue } from "./i18n.ts"
import type { Event, Turn, Session } from "../../shared/types"
export function token() {
  return sessionStorage.getItem("access") || ""
}
export async function request(path: string, method = "GET", body?: unknown, signal?: AbortSignal) {
  const file = body instanceof File
  const res = await fetch("/api" + path, {
    method,
    signal,
    redirect: "error",
    referrerPolicy: "no-referrer",
    headers: {
      "x-comfy-agent": "1",
      ...(token() ? { Authorization: "Bearer " + token() } : {}),
      ...(body !== undefined ? { "content-type": file ? body.type : "application/json" } : {}),
    },
    body: file ? body : JSON.stringify(body),
  })
  if (res.status === 401) window.dispatchEvent(new CustomEvent("login"))
  if (!res.ok) throw Error((await res.json().catch(() => null))?.error || tr("无法连接 API 服务"))
  return res
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return (await request(path, method, body, signal)).json()
}
export async function stream(id: string, turn: Turn, signal: AbortSignal, onEvent: (e: Event) => void) {
  const res = await request("/sessions/" + id + "/chat", "POST", turn, signal)
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ""
  let chat: Session | undefined
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    const lines = (pending + value).split("\n")
    pending = lines.pop()!
    for (const line of lines) {
      const e = JSON.parse(line) as Event
      if (e.type === "error") throw Error(e.value)
      if (e.type === "done") chat = e.session
      onEvent(e)
    }
  }
  if (!chat) throw Error(tr("响应中断，请重新打开对话检查结果"))
  return chat
}
export function errorText(e: unknown) {
  if (!(e instanceof Error)) return tr("操作失败")
  const engine = /^内置引擎请求失败（(\d{3})），请检查引擎状态与请求参数$/.exec(e.message)
  if (engine) return tr("内置引擎请求失败（{0}），请检查引擎状态与请求参数").replace("{0}", engine[1])
  const settings = "，请查看工作台设置"
  if (e.message.endsWith(settings)) return tr(e.message.slice(0, -settings.length)) + tr(settings)
  return e.message
    .split("\n")
    .map((line) => (/^\d+ · /.test(line) ? validationIssue(line) : tr(line)))
    .join("\n")
}
export function download(name: string, graph: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(graph, null, 2)], { type: "application/json" }),
  )
  const a = document.createElement("a")
  a.href = url
  a.download = name + ".json"
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
