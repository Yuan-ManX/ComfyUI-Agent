import assert from "node:assert/strict"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { config } from "../api/config.ts"
import { createServer } from "../api/server.ts"
import { Comfy } from "../api/services/comfy.ts"
import { Runtime } from "../comfyui/runtime.ts"
import { version } from "../comfyui/install.ts"

test("内置引擎独立启动、就绪和退出，准备期间不发送工作流", async (t) => {
  const cfg = config({})
  let stopped = false
  const runtime = new Runtime(async (pipe, signal, phase) => {
    assert(!pipe.includes("://"))
    phase("starting")
    await new Promise<void>((done) => signal.addEventListener("abort", () => done()))
    stopped = true
  })
  const comfy = new Comfy(cfg, runtime)
  const fetchMock = t.mock.method(runtime, "request", async (url: string) => {
    assert.equal(url, "/studio/ready")
    return Response.json({ engine: "embedded", version })
  })
  assert.equal((await comfy.status()).phase, "source")
  assert.equal(runtime.start(), true)
  assert.equal(runtime.start(), false)
  await assert.rejects(comfy.submit({}), /启动中/)
  assert.equal(fetchMock.mock.callCount(), 0)
  assert.deepEqual(await comfy.status(), {
    resources: true,
    version,
    model: null,
    phase: "ready",
    online: true,
  })
  await runtime.close()
  assert(stopped)
  assert.equal(runtime.start(), false)
})

test("旧配置不改变内置引擎，缺少私有通道时不访问网络", async (t) => {
  const cfg = config({
    COMFY_URL: "https://example.test",
    COMFY_UI_URL: "https://example.test",
    COMFY_MODE: "external",
    DATABASE_PATH: ":memory:",
  })
  assert.deepEqual(cfg, config({ DATABASE_PATH: ":memory:" }))
  const { app, comfy } = createServer(cfg, false)
  t.after(() => app.close())
  const network = t.mock.method(globalThis, "fetch", () => {
    throw Error("Unexpected network request")
  })
  const health = await app.inject({ url: "/api/health", headers: { host: "localhost:6100" } })
  assert.equal(health.json().engine, "embedded")
  assert.equal((await comfy.status()).phase, "source")
  comfy.runtime.phase = "starting"
  assert.equal((await comfy.status()).online, false)
  await assert.rejects(comfy.models(), /启动中/)
  assert.equal(network.mock.callCount(), 0)
  const retry = await app.inject({
    method: "POST",
    url: "/api/engine/retry",
    headers: { host: "localhost:6100", "x-comfy-agent": "1" },
  })
  assert.equal(retry.statusCode, 409)
})

test("就绪检测只接受匹配的内置引擎", async (t) => {
  const runtime = new Runtime()
  const comfy = new Comfy(config({}), runtime)
  runtime.phase = "starting"
  let reply: object = { version }
  t.mock.method(runtime, "request", async () => Response.json(reply))
  assert.equal((await comfy.status()).online, false)
  reply = { engine: "embedded", version: "other" }
  assert.equal((await comfy.status()).online, false)
  reply = { engine: "embedded", version }
  const status = await comfy.status()
  assert.equal(status.online, true)
})

test("缺少节点时只使用内置节点目录", async (t) => {
  const runtime = new Runtime()
  runtime.phase = "ready"
  const requests: string[] = []
  t.mock.method(runtime, "request", async (path: string) => {
    requests.push(path)
    return Response.json({})
  })
  const result = await new Comfy(config({}), runtime).diagnose({
    "1": { class_type: "Fixture", inputs: {} },
  })
  assert.deepEqual(requests, ["/object_info"])
  assert(result.issues.some((issue) => issue.includes("模型与节点")))
})

test("异常退出后可以重试，重复点击不生成多个进程", async () => {
  let count = 0
  const runtime = new Runtime(async () => {
    count++
  })
  runtime.start()
  await setImmediate()
  assert.equal(runtime.phase, "failed")
  assert(runtime.start())
  assert(!runtime.start())
  await runtime.close()
  assert.equal(count, 2)
})

test("工作台与原生画布均可读取内置引擎节点", async (t) => {
  const { createServer: createHTTP } = await import("node:http")
  const { canvasServer, engineRequest } = await import("../comfyui/transport.ts")
  const ticket = crypto.randomUUID()
  const engine = createHTTP((req, res) => {
    res.setHeader("content-type", "application/json")
    res.end(JSON.stringify({ path: req.url }))
  })
  const runtime = new Runtime(async (pipe, signal, stage) => {
    await new Promise<void>((resolve) => engine.listen(pipe, resolve))
    stage("starting")
    await new Promise<void>((resolve) =>
      signal.addEventListener("abort", () => engine.close(() => resolve())),
    )
  })
  t.after(() => runtime.close())
  runtime.start()
  if (!engine.listening) await new Promise((resolve) => engine.once("listening", resolve))
  const result = await engineRequest(runtime.pipe, "/object_info", {})
  assert.equal((await result.json()).path, "/object_info")
  runtime.phase = "ready"
  const server = canvasServer(() => {}, runtime, ticket)
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  t.after(() => server.close())
  const addr = server.address()
  assert(addr && typeof addr !== "string")
  const { get } = await import("node:http")
  const path = await new Promise<string>((resolve, reject) => {
    get(
      {
        host: "127.0.0.1",
        port: addr.port,
        path: "/canvas/api/nodes",
        headers: { host: "localhost:7100", cookie: "studio_canvas=" + ticket },
      },
      (response) => {
        let body = ""
        response.on("data", (chunk) => (body += chunk))
        response.on("end", () => resolve(body))
      },
    ).on("error", reject)
  })
  assert.equal(JSON.parse(path).path, "/api/nodes")
})
