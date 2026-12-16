import test from "node:test"
import assert from "node:assert/strict"
import { createServer } from "../api/server.ts"
import { config } from "../api/config.ts"
import { build } from "../agent/workflow.ts"
import type { Event, Session } from "../shared/types.ts"

function setup(llm = false) {
  const cfg = config({
    DATABASE_PATH: ":memory:",
    APP_TOKEN: crypto.randomUUID(),
    LLM_API_KEY: llm ? "fake-key" : "",
    LLM_BASE_URL: "http://fake-llm/v1",
    COMFY_URL: "http://fake-comfy",
  })
  const server = createServer(cfg, false)
  const headers = { host: "localhost:4000", authorization: "Bearer " + cfg.token, "x-comfy-agent": "1" }
  const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
    server.app.inject({ method, url: "/api" + url, payload, headers })
  const create = async () => (await call("POST", "/sessions")).json<Session>()
  async function send(s: Session, text: string, mode = "agent") {
    const response = await call("POST", "/sessions/" + s.id + "/chat", {
      revision: s.revision,
      text,
      options: { mode },
    })
    assert.equal(response.statusCode, 200, response.body)
    const events = response.body
      .trim()
      .split("\n")
      .map((e) => JSON.parse(e) as Event)
    return events
  }
  return { ...server, headers, call, create, send }
}
const done = (events: Event[]) => {
  const last = events.at(-1)
  assert(last?.type === "done", JSON.stringify(events))
  return last.session
}
const catalog = Object.fromEntries(
  Object.values(build("demo")).map((n) => [
    n.class_type,
    {
      input: {
        required: n.class_type === "CheckpointLoaderSimple" ? { ckpt_name: [["sd.safetensors"]] } : {},
      },
      output_node: n.class_type === "SaveImage",
    },
  ]),
)
const json = (data: unknown) => Response.json(data)
const inputUrl = (v: Parameters<typeof fetch>[0]) => new URL(v instanceof Request ? v.url : v)
test("权限、请求来源、跨域写入保护与校验", async (t) => {
  const { app, call, headers } = setup()
  t.after(() => app.close())
  for (const [h, code] of [
    [{ host: "localhost:4000" }, 401],
    [{ ...headers, origin: "https://elsewhere.example" }, 403],
    [{ ...headers, "x-comfy-agent": "0" }, 403],
    [{ ...headers, host: "bad.example" }, 403],
  ] as const) {
    assert.equal(
      (await app.inject({ url: "/api/sessions", method: "POST", headers: h })).statusCode,
      code,
    )
  }
  assert.equal((await call("POST", "/validate", { nodes: [], links: [] })).statusCode, 400)
  assert.equal((await call("GET", "/jobs/unknown/files/0")).statusCode, 404)
})
test("本地模式多轮编辑、只读诊断、版本恢复、错误回滚", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("offline")
  })
  const { app, create, send, call, store } = setup()
  t.after(() => app.close())
  const first = done(await send(await create(), "一座雪山"))
  const second = done(await send(first, "设置为 768x1024，步数改成 32，种子 0"))
  const g = second.graph
  assert.equal(g["4"].inputs.width, 768)
  assert.equal(g["5"].inputs.steps, 32)
  assert.equal(g["5"].inputs.seed, 0)
  assert.deepEqual(g["2"], first.graph["2"])
  const third = done(await send(second, "请解释", "inspect"))
  assert.equal(third.revision, 2)
  assert.equal(third.messages.length, 6)
  const path = "/sessions/" + first.id
  assert.equal((await call("PUT", path + "/graph", { revision: 1, graph: first.graph })).statusCode, 409)
  assert.equal(
    (await call("PUT", path + "/graph", { revision: 2, graph: first.graph })).json().revision,
    3,
  )
  assert.equal((await call("POST", path + "/run", { revision: 3 })).statusCode, 503)
  const bad = await send(store.get(first.id), "步数改成999")
  assert.equal(bad.at(-1)?.type, "error")
  assert.equal(store.get(first.id).revision, 3)
})
test("模拟 ComfyUI 的真实路由，提交、排队、历史、输出下载与定向取消", async (t) => {
  let phase = 0,
    submissions = 0
  const id = crypto.randomUUID()
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init: RequestInit) => {
    const url = inputUrl(input)
    switch (url.pathname) {
      case "/object_info":
      case "/object_info/CheckpointLoaderSimple":
        return json(catalog)
      case "/prompt": {
        assert.equal(JSON.parse(String(init.body)).prompt["1"].inputs.ckpt_name, "sd.safetensors")
        return json({ prompt_id: submissions++ === 0 ? id : "job2" })
      }
      case "/queue":
        return json({
          queue_running: phase === 1 ? [[1, id]] : [],
          queue_pending: phase === 0 ? [[1, id]] : [],
        })
      case "/history/" + id:
        return json({
          [id]: {
            outputs: { 7: { images: [{ filename: "a.png", subfolder: "", type: "output" }] } },
            status: { status_str: "success" },
          },
        })
      case "/view":
        assert.equal(url.searchParams.get("filename"), "a.png")
        return new Response("png-binary", { headers: { "content-type": "image/png" } })
      case "/api/jobs/job2/cancel":
        return json({ cancelled: true })
      case "/upload/image": {
        const file = (init.body as FormData).get("image") as File
        return json({ name: file.name, subfolder: "comfy-agent" })
      }
    }
    throw Error(url.pathname)
  })
  const { app, headers, create, send, call, jobs, store } = setup()
  t.after(() => app.close())
  const image = await app.inject({
    url: "/api/images",
    headers: { ...headers, "content-type": "image/png" },
    method: "POST",
    payload: Buffer.from("89504e470d0a1a0a", "hex"),
  })
  assert.match(image.json().image, /^comfy-agent\//)
  const chat = done(await send(await create(), "一片云"))
  assert.equal(submissions, 0)
  const path = "/sessions/" + chat.id
  const run = () => call("POST", path + "/run", { revision: 1 })
  assert.equal((await run()).json().id, id)
  assert.equal((await run()).statusCode, 409)
  assert.equal((await call("DELETE", path)).statusCode, 409)
  for (const [p, status] of ["pending", "running", "success"].entries()) {
    phase = p
    await jobs.refresh()
    assert.equal(store.job(id).status, status)
  }
  assert.equal((await call("GET", "/jobs/" + id + "/files/0")).body, "png-binary")
  await run()
  assert.equal((await call("POST", "/jobs/job2/cancel")).json().status, "cancelled")
  assert.equal((await call("DELETE", path)).statusCode, 200)
  assert.equal(store.jobs().length, 0)
})
test("ComfyUI-Agent 调用流式 Chat Completions，校验工具调用及只读模式", async (t) => {
  const requests: Record<string, any>[] = []
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0], init: RequestInit) => {
    const url = inputUrl(input)
    if (url.hostname === "fake-comfy") return json(catalog)
    const body = JSON.parse(String(init.body))
    requests.push(body)
    const n = requests.length
    const delta =
      n === 1
        ? {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_1",
                type: "function",
                function: {
                  name: "create_workflow",
                  arguments: JSON.stringify({ prompt: "misty forest" }),
                },
              },
            ],
          }
        : { role: "assistant", content: "完成检查" }
    const packet = (delta: object, finish_reason: string | null) =>
      "data: " +
      JSON.stringify({
        id: "id",
        model: "gpt-4.1-mini",
        object: "chat.completion.chunk",
        created: 1234,
        choices: [{ index: 0, delta, finish_reason }],
      }) +
      "\n\n"
    return new Response(
      packet(delta, null) + packet({}, n === 1 ? "tool_calls" : "stop") + "data: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } },
    )
  })
  const { app, create, send } = setup(true)
  t.after(() => app.close())
  const events = await send(await create(), "绘制雾林")
  const s = done(events)
  assert.equal(requests.length, 2)
  assert(events.some((e) => e.type === "tool"))
  assert.equal(s.graph["2"].inputs.text, "misty forest")
  assert(requests[1].messages.some((m: any) => m.role === "tool"))
  const next = done(await send(s, "检查", "inspect"))
  assert.equal(next.revision, s.revision)
  assert(requests[2].messages.some((m: any) => m.role === "user" && m.content.includes("绘制雾林")))
  assert(!requests[2].tools.some((t: any) => t.function.name === "create_workflow"))
})

test("子目录图片回读与只读模式的写入限制", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    json({
      LoadImage: {
        input: { required: { image: [["example.png"], { image_upload: true }] } },
        output: ["IMAGE"],
      },
      PreviewImage: { input: { required: { images: ["IMAGE"] } }, output_node: true },
    }),
  )
  const { app, create, send, comfy } = setup()
  t.after(() => app.close())
  const chat = done(await send(await create(), "/demo", "inspect"))
  assert.equal(chat.revision, 0)
  const result = await comfy.diagnose({
    "1": { class_type: "LoadImage", inputs: { image: "comfy-agent/1234-abcd.png" } },
    "2": { class_type: "PreviewImage", inputs: { images: ["1", 0] } },
  })
  assert.deepEqual(result.issues, [])
})
test("运行失败保留节点报错，离线时不误报成功", async (t) => {
  let offline = false
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0]) => {
    if (offline) throw Error("offline")
    if (inputUrl(input).pathname === "/queue") return json({ queue_running: [], queue_pending: [] })
    return json({
      job: {
        outputs: {},
        status: {
          status_str: "error",
          messages: [["execution_error", { node_id: "3", exception_message: "out of memory" }]],
        },
      },
    })
  })
  const { app, store, jobs, create, send } = setup()
  t.after(() => app.close())
  const chat = done(await send(await create(), "/demo"))
  store.addJob("job", chat)
  offline = true
  await assert.rejects(jobs.refresh(), /连接/)
  assert.equal(store.job("job").status, "pending")
  offline = false
  await jobs.refresh()
  assert.equal(store.job("job").status, "error")
  assert.match(store.job("job").error, /节点 3 .*out of memory/)
})
test("模型中断时丢弃工具草稿，保留原始会话", async (t) => {
  let count = 0
  t.mock.method(globalThis, "fetch", async (input: Parameters<typeof fetch>[0]) => {
    if (inputUrl(input).hostname === "fake-comfy") return json(catalog)
    if (count++) return new Response("denied", { status: 401 })
    const chunk = {
      id: "id",
      model: "demo",
      object: "chat.completion.chunk",
      created: 1234,
      choices: [
        {
          index: 0,
          delta: {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_1",
                type: "function",
                function: { name: "create_workflow", arguments: JSON.stringify({ prompt: "forest" }) },
              },
            ],
          },
          finish_reason: "tool_calls",
        },
      ],
    }
    return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" },
    })
  })
  const { app, store, create, send } = setup(true)
  t.after(() => app.close())
  const chat = await create()
  const events = await send(chat, "test")
  assert(events.some((e) => e.type === "tool"))
  assert.equal(events.at(-1)?.type, "error")
  assert.deepEqual(store.get(chat.id), chat)
  assert(!JSON.stringify(events).includes("fake-key"))
})

test("服务状态和任务错误不回传代理路径、上游输入或异常原文", async (t) => {
  const { app, comfy, cfg, call } = setup()
  t.after(() => app.close())
  cfg.comfy = "https://proxy.example/private-route"
  cfg.checkpoint = "private-model"
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/system_stats")) return json({})
    if (url.includes("/history/"))
      return json({
        job: {
          status: {
            status_str: "error",
            messages: [["execution_error", { node_id: "8", exception_message: "private-input" }]],
          },
        },
      })
    return Response.json({ error: { message: "private-input" } }, { status: 400 })
  })
  const status = await call("GET", "/status")
  assert.equal(status.json().comfy, "https://proxy.example")
  assert.doesNotMatch(status.body, /private-/)
  const result = await comfy.history("job")
  assert.match(result!.error, /节点 8/)
  assert.doesNotMatch(result!.error, /private-/)
  const models = await call("GET", "/models")
  assert.equal(models.statusCode, 502)
  assert.doesNotMatch(models.body, /private-/)
})

test("模型请求在网络调用前拦截本地路径和凭据，错误不回显内容", async (t) => {
  const { app, create, send, cfg, store } = setup(true)
  t.after(() => app.close())
  const network = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 401 }))
  const session = await create()
  for (const value of [
    ["", "Users", "example", "photo"].join("/"),
    ["C:", "Users", "example", "photo"].join("\\"),
    "192.168.1.7",
    cfg.key,
    cfg.token,
    "Bearer " + crypto.randomUUID(),
  ]) {
    const events = await send(session, "请检查 " + value)
    assert.equal(events.at(-1)?.type, "error")
    assert.match(JSON.stringify(events), /已阻止/)
    assert(!JSON.stringify(events).includes(value))
  }
  assert.equal(network.mock.callCount(), 0)
  assert.deepEqual(store.get(session.id), session)
  assert.equal(done(await send(session, "/help")).revision, 0)
  assert.equal(network.mock.callCount(), 0)
})

test("本地指令和敏感历史留在工作台，模型请求不携带工作区 ID 和设备标识", async (t) => {
  const { app, create, send, store, cfg } = setup(true)
  t.after(() => app.close())
  const session = await create()
  const marker = crypto.randomUUID()
  store.save(session.id, 0, undefined, "/status", { text: marker, tools: ["查询设备"] })
  store.save(session.id, 0, undefined, "notes " + cfg.token, { text: "private response", tools: [] })
  let sent = false
  t.mock.method(globalThis, "fetch", async (_: unknown, init: RequestInit) => {
    const body = String(init.body)
    const headers = new Headers(init.headers)
    sent =
      body.includes("control prompt") &&
      ![marker, session.id, cfg.token, "private response"].some((v) => body.includes(v)) &&
      ![...headers.keys()].some((k) => k.startsWith("x-stainless-") || k.includes("session")) &&
      headers.get("user-agent") === "ComfyUI-Agent" &&
      headers.get("authorization") === "Bearer " + cfg.key &&
      init.redirect === "error"
    return new Response(null, { status: 401 })
  })
  await send(session, "control prompt")
  assert(sent)
})

test("外部引擎提交前拦截敏感内容，浏览器只接收节点编辑所需信息", async (t) => {
  const { app, comfy, call } = setup()
  t.after(() => app.close())
  const path = ["", "home", "example", "workspace"].join("/")
  const network = t.mock.method(globalThis, "fetch", async () =>
    json({
      Example: {
        description: "plugin metadata",
        input: {
          required: {
            api_key: ["STRING", { default: "hidden-value" }],
            file: ["STRING", { default: path }],
            steps: ["INT", { min: 1, max: 50, default: 25 }],
          },
        },
        output: ["IMAGE"],
      },
    }),
  )
  await assert.rejects(comfy.submit(build(path)), /已阻止/)
  assert.equal(network.mock.callCount(), 0)
  const response = await call("GET", "/nodes?name=Example")
  assert.equal(response.statusCode, 200)
  assert(![path, "hidden-value", "plugin metadata"].some((value) => response.body.includes(value)))
  assert.equal(response.json().input.required.steps[1].default, 25)
})

test("模型调用读取画布后逐轮复查，阻止工具返回的敏感文本进入第二次请求", async (t) => {
  const { app, store, create, send } = setup(true)
  t.after(() => app.close())
  const session = await create()
  const content = ["", "home", "example", "workspace"].join("/")
  const chat = store.save(session.id, 0, build(content), "example")
  const calls = t.mock.method(globalThis, "fetch", async () => {
    const chunk = {
      id: "id",
      model: "demo",
      object: "chat.completion.chunk",
      created: 1234,
      choices: [
        {
          index: 0,
          finish_reason: "tool_calls",
          delta: {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_1",
                type: "function",
                function: { name: "read_graph", arguments: "{}" },
              },
            ],
          },
        },
      ],
    }
    return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" },
    })
  })
  const events = await send(chat, "请读取画布")
  assert.equal(calls.mock.callCount(), 1)
  assert(events.some((e) => e.type === "tool"))
  assert.match(JSON.stringify(events), /已阻止/)
  assert(!JSON.stringify(events).includes(content))
  assert.deepEqual(store.get(chat.id), chat)
})
