import { useSyncExternalStore } from "react"
import { feedback, issueText } from "../../shared/feedback.ts"
import { languages, isLanguage, translate, type Language } from "../../shared/language.ts"
import { messages } from "./messages.ts"

export { languages }

const storageKey = "comfyui-agent:language"
const listeners = new Set<() => void>()

function initialLanguage(): Language {
  if (typeof window === "undefined") return "en"
  const link = new URLSearchParams(location.search).get("lang")
  if (link !== null) return isLanguage(link) ? link : "en"
  try {
    const saved = localStorage.getItem(storageKey)
    if (isLanguage(saved)) return saved
  } catch {
    /* The studio also works without storage. */
  }
  return "en"
}
let language = initialLanguage()
if (typeof document !== "undefined") document.documentElement.lang = language
export const currentLanguage = () => language
export function setLanguage(value: string) {
  if (!isLanguage(value)) return
  language = value
  document.documentElement.lang = value
  try {
    localStorage.setItem(storageKey, value)
  } catch {
    /* session only */
  }
  const url = new URL(location.href)
  if (url.searchParams.has("lang")) {
    url.searchParams.set("lang", value)
    history.replaceState(history.state, "", url)
  }
  for (const notify of listeners) notify()
}
function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}
export function useLanguage() {
  return useSyncExternalStore(subscribe, currentLanguage)
}

// Translate UI labels only. Never rewrite prompts, chat history or workflow inputs.
export function tr(label: string): string {
  return translate(language, Object.hasOwn(messages, label.trim()) ? messages : feedback, label)
}
export const validationIssue = (line: string) => issueText(line, language)
const negativeTitles = new Set(["负向提示词", ...feedback["负向提示词"]])
export const isNegativePrompt = (title: string) => negativeTitles.has(title)
export function nodeLabel(label: string) {
  const branch = /^(对照采样 · #|对照输出 · #)(\d+)$/.exec(label)
  return branch ? tr(branch[1]) + branch[2] : tr(label)
}
