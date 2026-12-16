import assert from "node:assert/strict"
import { test } from "node:test"
import { setImmediate } from "node:timers/promises"
import { config } from "../api/config.ts"
import { createServer } from "../api/server.ts"
import { Comfy } from "../api/services/comfy.ts"
import { Runtime } from "../comfyui/runtime.ts"
import { engineEnv, verifySource, version } from "../comfyui/install.ts"

test("本地引擎独立启动、就绪和退出，准备期间不发送工作流", async (t) => {
  const cfg = config({ COMFY_INTERNAL_PORT: "49123", COMFY_API_KEY: "private" })
  assert.equal(cfg.engine, "managed")
  assert.equal(cfg.comfyKey, "")
  let stopped = false
  const runtime = new Runtime(cfg, async (port, signal, phase) => {
    assert.equal(port, "49123")
    phase("starting")
    await new Promise<void>((done) => signal.addEventListener("abort", () => done()))
    stopped = true
  })
  const comfy = new Comfy(cfg, runtime)
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "http://127.0.0.1:49123/system_stats")
    return Response.json({ system: { comfyui_version: version }, devices: [{ name: "cpu" }] })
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
    comfy: cfg.comfy,
    comfyUI: undefined,
    phase: "ready",
    online: true,
    device: "cpu",
  })
  await runtime.close()
  assert(stopped)
  assert.equal(runtime.start(), false)
})

test("外部引擎与仅编辑模式不会安装或启动本地引擎", async (t) => {
  for (const env of [{ COMFY_MODE: "editor" }, { COMFY_URL: "http://example.test:8188" }]) {
    const cfg = config({ ...env, DATABASE_PATH: ":memory:" })
    const { app, comfy } = createServer(cfg, false)
    t.after(() => app.close())
    assert.equal(cfg.engine, env.COMFY_URL ? "external" : "editor")
    assert.equal(comfy.runtime.start(), false)
    if (!env.COMFY_URL) {
      assert.equal((await comfy.status()).online, false)
      await assert.rejects(comfy.models(), /仅编辑/)
    }
    const retry = await app.inject({
      method: "POST",
      url: "/api/engine/retry",
      headers: { host: "localhost:4000", "x-comfy-agent": "1" },
    })
    assert.equal(retry.statusCode, 409)
  }
})

test("异常退出后可以重试，重复点击不生成多个进程", async () => {
  let count = 0
  const runtime = new Runtime(config({}), async () => {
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

test("拒绝损坏的引擎源码，子进程不继承工作台密钥", () => {
  assert.throws(() => verifySource(new Uint8Array([42])), /checksum/)
  assert.deepEqual(
    engineEnv({
      PATH: "bin",
      APP_TOKEN: "private",
      LLM_API_KEY: "private",
      COMFY_API_KEY: "private",
      NODE_OPTIONS: "ignored",
      PYTHONPATH: "ignored",
    }),
    { PATH: "bin" },
  )
})
