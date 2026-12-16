import { z } from "zod"
const endpoint = z.url({ protocol: /^https?$/ }).transform((v) => {
  const url = new URL(v)
  if (url.username || url.password || url.search || url.hash)
    throw Error("请使用不含凭据和查询参数的服务地址")
  return url.href.replace(/\/+$/, "")
})
export function config(env: NodeJS.ProcessEnv = process.env) {
  const host = env.WEB_HOST || "127.0.0.1"
  const token = env.APP_TOKEN || ""
  const origin = env.PUBLIC_ORIGIN ? new URL(env.PUBLIC_ORIGIN).origin : ""
  if ((origin || host !== "127.0.0.1") && (!origin || token.length < 24))
    throw Error("对外服务必须设置 PUBLIC_ORIGIN 和至少 24 位的 APP_TOKEN")
  const mode = z.enum(["managed", "editor"]).parse(env.COMFY_MODE || "managed")
  const engine = mode === "editor" ? mode : env.COMFY_URL ? ("external" as const) : mode
  const port = z.coerce
    .number()
    .int()
    .min(1024)
    .max(65535)
    .parse(env.COMFY_INTERNAL_PORT || 8189)
  return {
    engine,
    db: env.DATABASE_PATH || "./data/studio.db",
    host,
    token,
    origin,
    comfy: endpoint.parse(env.COMFY_URL || "http://127.0.0.1:" + port),
    comfyUI: engine === "external" && env.COMFY_UI_URL ? endpoint.parse(env.COMFY_UI_URL) : undefined,
    comfyKey: engine === "external" ? env.COMFY_API_KEY || "" : "",
    checkpoint: env.COMFY_CHECKPOINT || "",
    key: env.LLM_API_KEY || "",
    model: env.LLM_MODEL || "gpt-4.1-mini",
    base: endpoint.parse(env.LLM_BASE_URL || "https://api.openai.com/v1"),
  }
}
export type Config = ReturnType<typeof config>
