export const languages = {
  en: "English",
  "zh-CN": "简体中文",
  ja: "日本語",
  ko: "한국어",
  es: "Español",
} as const
export type Language = keyof typeof languages
export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && Object.hasOwn(languages, value)
}

// Chinese source text is the message key. Each row has one translation per other locale.
export type Messages = Record<string, readonly [en: string, ja: string, ko: string, es: string]>
const columns = { en: 0, ja: 1, ko: 2, es: 3 } as const

export function translate(language: Language, dictionary: Messages, source: string) {
  if (language === "zh-CN") return source
  const key = source.trim()
  if (!Object.hasOwn(dictionary, key)) return source
  return source.replace(key, () => dictionary[key][columns[language]])
}
