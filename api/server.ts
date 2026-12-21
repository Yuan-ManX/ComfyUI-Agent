import { canvasServer } from "../comfyui/transport.ts"
import Fastify from "fastify"
import { timingSafeEqual, createHash } from "node:crypto"
import { ZodError } from "zod"
import { config, type Config } from "./config.ts"
import { Store } from "./data/store.ts"
import { Comfy } from "./services/comfy.ts"
import { Jobs } from "./services/jobs.ts"
import { Problem } from "./errors.ts"
import { sessions } from "./routes/sessions.ts"
import { resources } from "./routes/resources.ts"
import { studio } from "./routes/studio.ts"

export type Services = { cfg: Config; store: Store; comfy: Comfy; jobs: Jobs }
const hash = (v: string) => createHash("sha256").update(v).digest()
export function createServer(cfg = config(), logger = true) {
  const comfy = new Comfy(cfg)
  const ticket = crypto.randomUUID()
  const canvas = new AbortController()
  const app = Fastify({
    serverFactory: (handler) => canvasServer(handler, comfy.runtime, ticket, canvas.signal),
    logger: logger
      ? {
          level: "info",
          base: null,
          serializers: {
            err: () => ({ type: "internal", message: "request failed", stack: "" }),
            req: (r) => ({ method: r.method, path: r.routeOptions?.url }),
          },
        }
      : false,
    requestIdHeader: false,
    disableRequestLogging: true,
    bodyLimit: 2 * 1024 * 1024,
  })
  const store = new Store(cfg.db)
  const jobs = new Jobs(store, comfy)
  const services = { cfg, store, comfy, jobs }
  const origins = new Set([
    "http://localhost:6100",
    "http://127.0.0.1:6100",
    "http://localhost:7100",
    "http://127.0.0.1:7100",
  ])
  if (cfg.origin) origins.add(cfg.origin)
  const hosts = new Set(Array.from(origins, (o) => new URL(o).host))
  app.addHook("onRequest", async (r, res) => {
    res.header("cache-control", "no-store")
    if (
      !hosts.has(r.host) ||
      (r.headers.origin && !origins.has(r.headers.origin)) ||
      r.headers["sec-fetch-site"] === "cross-site"
    )
      throw new Problem(403, "请求来源未获授权")
    if (r.url === "/api/health") return
    if (cfg.token && !timingSafeEqual(hash("Bearer " + cfg.token), hash(r.headers.authorization || "")))
      throw new Problem(401, "请输入工作区访问令牌")
    if (r.url === "/api/status" && cfg.localWorkspace)
      res.header("set-cookie", "studio_canvas=" + ticket + "; HttpOnly; SameSite=Strict; Path=/canvas/")
    if (r.method !== "GET" && r.headers["x-comfy-agent"] !== "1")
      throw new Problem(403, "缺少工作区请求标识")
  })
  app.setErrorHandler((e, req, reply) => {
    if (e instanceof ZodError)
      return reply
        .code(400)
        .send({ error: "参数无效，请检查请求格式", fields: e.issues.slice(0, 6).map((i) => i.path) })
    if (e instanceof Problem) return reply.code(e.statusCode).send({ error: e.message })
    if (
      e instanceof Error &&
      "statusCode" in e &&
      typeof e.statusCode === "number" &&
      e.statusCode < 500
    )
      return reply.code(e.statusCode).send({ error: "不支持的请求格式或内容过大" })
    req.log.error("request failed")
    return reply.code(500).send({ error: "服务异常", requestId: req.id })
  })
  app.get("/api/health", () => ({ ok: true, service: "ComfyUI-Agent", engine: "embedded" }))
  sessions(app, services)
  studio(app, services)
  resources(app, services)
  const timer = setInterval(() => {
    if (comfy.runtime.phase === "starting") void comfy.status()
    void jobs.refresh().catch(() => app.log.warn("ComfyUI queue unavailable"))
  }, 2500)
  timer.unref()
  // A live editor socket would otherwise keep HTTP shutdown waiting for the engine.
  app.addHook("preClose", async () => canvas.abort())
  app.addHook("onClose", async () => {
    clearInterval(timer)
    await comfy.runtime.close()
    await jobs.drain()
    store.close()
  })
  return { app, ...services }
}
