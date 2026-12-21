import test from "node:test"
import assert from "node:assert/strict"
import { createServer } from "../api/server.ts"
import { config } from "../api/config.ts"
import { build } from "../agent/workflow.ts"
import type { Event, Session } from "../shared/types.ts"

function setup(llm = false) {
  const cfg = config({
    DATABASE_PATH: ":memory:",
    LLM_API_KEY: llm ? "fake-key" : "",
    LLM_BASE_URL: "http://fake-llm/v1",
  })
  const server = createServer(cfg, false)
  server.comfy.runtime.phase = "ready"
  server.comfy.runtime.request = (path, init) => fetch("http://fake-comfy" + path, init)
  const headers = { host: "localhost:6100", "x-comfy-agent": "1" }
  const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
    server.app.inject({ method, url: "/api" + url, payload, headers })
  const create = async () => (await call("POST", "/sessions")).json<Session>()
  async function send(s: Session, text: string, mode = "agent", language?: string) {
    const response = await call("POST", "/sessions/" + s.id + "/chat", {
      revision: s.revision,
      text,
      options: { mode },
      language,
    })
    assert.equal(response.statusCode, 200, "Unexpected chat response status")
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
  assert(last?.type === "done", "Chat did not finish")
  return last.session
}
test("切换语言仅改变新回复，保留历史和工作流", async (t) => {
  const { app, create, send } = setup()
  t.after(() => app.close())
  let chat = await create()
  for (const [lang, word] of Object.entries({
    en: "solid-color",
    "zh-CN": "纯色",
    ja: "単色",
    ko: "단색",
    es: "color sólido",
  })) {
    const next = done(await send(chat, "/demo", "agent", lang))
    assert(next.messages.at(-1)?.text.includes(word), lang)
    assert.deepEqual(next.messages.slice(0, -2), chat.messages)
    if (chat.revision) assert.deepEqual(next.graph, chat.graph)
    chat = next
  }
})
test("多语言调参保留原始提示词和其他节点", async (t) => {
  const { app, create, send } = setup()
  t.after(() => app.close())
  const first = done(await send(await create(), "A red kite"))
  let chat = first
  for (const [lang, text] of Object.entries({
    en: "25 steps, seed 14",
    "zh-CN": "26 步，种子 15",
    ja: "27ステップ、シード 16",
    ko: "28스텝, 시드 17",
    es: "29 pasos, semilla 18",
  })) {
    const next = done(await send(chat, text, "agent", lang))
    const expected = structuredClone(first.graph)
    expected["5"].inputs.steps = Number(text.slice(0, 2))
    expected["5"].inputs.seed = Number(text.slice(-2))
    assert.deepEqual(next.graph, expected, lang)
    chat = next
  }
})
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
test("无效工作流与缺失的任务输出返回对应状态码", async (t) => {
  const { app, call } = setup()
  t.after(() => app.close())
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
              {
                index: 1,
                id: "call_2",
                type: "function",
                function: { name: "request_control", arguments: JSON.stringify({ name: "run" }) },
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
  const { app, create, send, store } = setup(true)
  t.after(() => app.close())
  const events = await send(await create(), "绘制雾林")
  const s = done(events)
  const final = events.at(-1)
  assert(final?.type === "done")
  assert.deepEqual(final.action, { name: "run" })
  assert.equal(store.jobs().length, 0)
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
  await assert.rejects(jobs.refresh(), /引擎/)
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

test("中英文影响分析在本机运行并保留原图", async (t) => {
  const { app, create, send, store } = setup(true)
  t.after(() => app.close())
  const session = await create()
  const graph = build("synthetic prompt")
  const saved = store.save(session.id, 0, graph, "test")
  const requests = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }))
  for (const text of ["/impact 5", "修改节点 5 会影响哪些节点？"]) {
    const reply = done(await send(saved, text))
    assert.deepEqual(reply.graph, graph)
    assert.equal(reply.revision, 1)
    const message = reply.messages.at(-1)!.text
    assert.match(message, /2 个下游节点/)
    assert.match(message, /直接相连\s+#6/)
    assert.match(message, /分支末端\s+#7/)
  }
  for (const text of ["/impact", "/impact 500", "/impact bad"]) {
    assert.equal(done(await send(saved, text, "inspect")).revision, 1)
  }
  assert.equal(requests.mock.callCount(), 0)
})

test("对照分支由本地 Agent 生成，保留原版本，拒绝旧请求和诊断模式写入", async (t) => {
  const { app, store, comfy, create, send, call } = setup(true)
  t.after(() => app.close())
  const session = await create()
  const graph = build("synthetic", { mode: "agent", checkpoint: "fixture", steps: 30, seed: 112 })
  const first = store.save(session.id, 0, graph, "test")
  const outgoing = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 401 }))
  t.mock.method(comfy, "diagnose", async () => ({ online: false, issues: [] }))
  assert.equal(done(await send(first, "/compare 5 steps=40", "inspect")).revision, 1)
  const second = done(await send(first, "对照 40 步，CFG 6"))
  assert.equal(second.revision, 2)
  assert.deepEqual(store.graph(session.id, 1), graph)
  assert.deepEqual(second.graph[5], graph[5])
  assert.equal(second.graph[8].inputs.steps, 40)
  assert.equal(second.graph[8].inputs.cfg, 6)
  assert.equal(second.graph[8].inputs.seed, 112)
  for (const prompt of ["改成 50 步", "/compare 5 steps=0", "/tune 5 cfg=-2", "/compare 99 steps=30"]) {
    assert.equal(done(await send(second, prompt)).revision, 2)
  }
  const stale = await call("POST", "/sessions/" + session.id + "/chat", {
    revision: 1,
    text: "/compare 5 steps=41",
  })
  assert.equal(stale.statusCode, 409)
  const third = done(await send(second, "/tune 8 steps=50"))
  assert.equal(third.graph[8].inputs.steps, 50)
  assert.equal(third.graph[5].inputs.steps, 30)
  assert.equal(outgoing.mock.callCount(), 0)
  assert.equal(store.jobs().length, 0)
})

test("分支编辑仅提交一个新版本，重新编辑独立的提示词不重复建节点", async (t) => {
  const { app, store, comfy, create, send } = setup(true)
  t.after(() => app.close())
  const first = store.save(
    (await create()).id,
    0,
    build("daylight", { mode: "agent", steps: 30 }),
    "initial",
  )
  let reject = false
  t.mock.method(comfy, "diagnose", async (g: Session["graph"]) => ({
    online: true,
    issues: reject && g["11"] ? ["invalid edit"] : [],
  }))
  const split = done(await send(first, "/compare 5 steps=40"))
  assert.equal(done(await send(split, "/prompt 10 snowfall", "inspect")).revision, 2)
  reject = true
  const failed = done(await send(split, "/prompt 10 snowfall"))
  assert.equal(failed.revision, 2)
  assert.deepEqual(failed.graph, split.graph)
  reject = false
  const events = await send(split, "只改输出 #10 的提示词：snowfall")
  const next = done(events)
  assert.equal(next.revision, 3)
  assert.deepEqual(store.graph(next.id, 2), split.graph)
  assert.deepEqual(next.graph[2], split.graph[2])
  assert.deepEqual(next.graph[8].inputs.positive, ["11", 0])
  assert.equal(next.graph[11].inputs.text, "snowfall")
  const reply = events.at(-1)
  assert(reply?.type === "done")
  assert.deepEqual(reply.action, { name: "run", arg: "10" })
  const final = done(await send(next, "/prompt 10 sunrise"))
  assert.equal(Object.keys(final.graph).length, 11)
  assert.equal(final.graph[11].inputs.text, "sunrise")
  assert.equal(store.jobs().length, 0)
})

test("多组对照只保存一次，任一分支失败则全部回退，运行仅返回建议", async (t) => {
  const { app, store, comfy, create, send } = setup(true)
  t.after(() => app.close())
  const graph = build("sample", { mode: "agent", steps: 30, seed: 157 })
  const first = store.save((await create()).id, 0, graph, "initial")
  let reject = true
  t.mock.method(comfy, "diagnose", async (graph: Session["graph"]) => ({
    online: true,
    issues: reject && graph[13] ? ["invalid"] : [],
  }))
  const text = "/compare 5 steps=20,30,40"
  assert.equal(done(await send(first, text, "inspect")).revision, 1)
  const failed = done(await send(first, text))
  assert.equal(failed.revision, 1)
  assert.deepEqual(failed.graph, graph)
  reject = false
  const events = await send(first, text, "agent", "en")
  const saved = done(events)
  assert.equal(saved.revision, 2)
  assert.deepEqual(store.graph(first.id, 1), graph)
  assert.equal(Object.keys(saved.graph).length, 13)
  const reply = events.at(-1)
  assert(reply?.type === "done")
  assert.deepEqual(reply.action, { name: "run", arg: "10,7,13" })
  assert.equal(store.jobs().length, 0)
})

test("采样分支有新增校验问题时保留原版本", async (t) => {
  const { app, store, comfy, create, send } = setup(true)
  t.after(() => app.close())
  const original = build("sample")
  const session = store.save((await create()).id, 0, original, "fixture")
  t.mock.method(comfy, "diagnose", async (g: typeof original) => ({
    online: true,
    issues: g[8] ? ["unsupported input"] : [],
  }))
  const requests = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }))
  const result = done(await send(session, "对照 73 步"))
  assert.equal(result.revision, 1)
  assert.deepEqual(result.graph, original)
  assert.match(result.messages.at(-1)!.text, /未保存/)
  assert.equal(requests.mock.callCount(), 0)
})

test("内置引擎本机控制指令、批量原子修改、版本冲突和选项保护", async (t) => {
  const { app, create, store, send, call, comfy } = setup(true)
  t.after(() => app.close())
  const initial = store.save((await create()).id, 0, build("fixture"), "test")
  const network = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 401 }))
  t.mock.method(comfy, "catalog", async () => catalog)
  const requested = (await send(initial, "运行工作流")).at(-1)
  assert(requested?.type === "done")
  assert.equal(requested.action?.name, "run")
  assert.equal(store.jobs().length, 0)
  const inspect = (await send(initial, "/run", "inspect")).at(-1)
  assert(inspect?.type === "done" && !inspect.action)
  const pick = done(await send(initial, "/pick 1 ckpt_name 1"))
  assert.equal(pick.graph[1].inputs.ckpt_name, "sd.safetensors")
  const next = done(await send(pick, "设置节点 5 的 steps 改为 36"))
  assert.equal(next.graph[5].inputs.steps, 36)
  for (const prompt of [
    '/batch ["/set 5 cfg 5","/connect 6 0 5 model"]',
    '/batch ["/set 5 cfg 3","/remove 99"]',
  ]) {
    assert.equal((await send(next, prompt)).at(-1)?.type, "error")
    assert.deepEqual(store.get(next.id), next)
  }
  const changed = done(await send(next, '/batch ["/set 5 cfg 5","/set 5 steps 37"]'))
  assert.equal(changed.revision, next.revision + 1)
  assert.equal(changed.graph[5].inputs.cfg, 5)
  assert.equal(changed.graph[5].inputs.steps, 37)
  assert.equal(
    (await call("POST", "/sessions/" + changed.id + "/chat", { revision: 1, text: "/run" })).statusCode,
    409,
  )
  assert.equal(network.mock.callCount(), 0)
})

test("释放显存只允许空闲的本地引擎并限定请求参数", async (t) => {
  const { app, call, comfy } = setup()
  t.after(() => app.close())
  let active = true,
    count = 0
  t.mock.method(comfy.runtime, "request", async (path: string, init: RequestInit) => {
    if (path === "/queue") return json({ queue_running: active ? [[1]] : [], queue_pending: [] })
    assert.equal(path, "/free")
    assert.equal(init.method, "POST")
    assert.deepEqual(JSON.parse(String(init.body)), { free_memory: true, unload_models: true })
    count++
    return new Response(null, { status: 200 })
  })
  assert.equal((await call("POST", "/engine/free")).statusCode, 409)
  assert.equal(count, 0)
  active = false
  assert.equal((await call("POST", "/engine/free")).statusCode, 200)
  assert.equal(count, 1)
})

test("只运行选定分支时独立校验，任务保留输出编号，版本仍可完整打开", async (t) => {
  const { app, create, call, store, comfy, send } = setup(true)
  t.after(() => app.close())
  const session = await create()
  const graph = build("fixture")
  const base = store.save(session.id, 0, graph, "first")
  const next = store.save(
    session.id,
    base.revision,
    {
      ...graph,
      "8": { class_type: "EmptyImage", inputs: { width: 128, height: 128, batch_size: 1, color: 42 } },
      "9": { class_type: "SaveImage", inputs: { images: ["8", 0], filename_prefix: "fixture" } },
    },
    "second",
  )
  const before = structuredClone(next.graph)
  const summary = done(await send(next, "哪些输出有变化？"))
  assert.match(summary.messages.at(-1)!.text, /#9 保存.*2 个节点有改动/)
  assert.equal(summary.revision, 2)
  let submitted = 0
  t.mock.method(comfy.runtime, "request", async (url: string, init: RequestInit) => {
    if (url === "/object_info") return json({ ...catalog, EmptyImage: { input: {} } })
    if (url === "/prompt") {
      const body = JSON.parse(String(init.body))
      assert.deepEqual(Object.keys(body.prompt), ["8", "9"])
      assert.deepEqual(body.partial_execution_targets, ["9"])
      submitted++
      return json({ prompt_id: "branch" })
    }
    if (url === "/queue") return json({ queue_running: [], queue_pending: [[1, "branch"]] })
    throw Error("Unexpected route")
  })
  const route = "/sessions/" + session.id + "/run"
  const run = (targets?: string[], revision = 2) =>
    call("POST", route + (targets ? "/outputs" : ""), { revision, targets })
  assert.equal((await call("POST", route + "/outputs", { revision: 2 })).statusCode, 400)
  assert.equal((await call("POST", route, { revision: 2, targets: ["9"] })).statusCode, 400)
  assert.equal((await run(["9"], 1)).statusCode, 409)
  assert.equal((await run([])).statusCode, 400)
  assert.equal((await run(["8"])).statusCode, 422)
  assert.equal((await run()).statusCode, 422)
  assert.equal(submitted, 0)
  const job = await run(["9"])
  assert.equal(job.statusCode, 200)
  assert.deepEqual(job.json().targets, ["9"])
  assert.deepEqual(store.job("branch").targets, ["9"])
  assert.equal(submitted, 1)
  assert.deepEqual(store.get(session.id).graph, before)
  assert.equal(store.versions(session.id).length, 2)
})

test("诊断、修复、插入与版本冲突共用一份工作流，等待确认才运行", async (t) => {
  const { app, create, call, send, store, comfy } = setup(true)
  t.after(() => app.close())
  const types = {
    EmptyImage: { input: {}, output: ["IMAGE"] },
    ImageInvert: { input: { required: { image: ["IMAGE"] } }, output: ["IMAGE"] },
    SaveImage: { input: { required: { images: ["IMAGE"] } }, output_node: true },
  }
  t.mock.method(comfy, "catalog", async () => types)
  const first = done(await send(await create(), "/demo"))
  const broken = done(await send(first, "/disconnect 2 images"))
  const diagnosis = (await send(broken, "检查工作流")).at(-1)
  assert(diagnosis?.type === "done" && diagnosis.action?.name === "repair")
  const path = "/sessions/" + broken.id + "/repairs"
  const preview = (await call("POST", path, { revision: 2 })).json()
  assert.equal(preview.ports[0].sources[0].previous, true)
  assert.equal(store.get(broken.id).revision, 2)
  const body = {
    revision: 2,
    choices: [{ node: "2", field: "images", source: "1", slot: 0 }],
    language: "en",
  }
  types.EmptyImage.output = ["MASK"]
  assert.equal((await call("POST", path, body)).statusCode, 422)
  types.EmptyImage.output = ["IMAGE"]
  const repaired = (await call("POST", path, body)).json<Session>()
  assert.equal(repaired.revision, 3)
  assert.deepEqual(repaired.graph, first.graph)
  assert.equal((await call("POST", path, body)).statusCode, 409)
  assert.equal(done(await send(repaired, "/insert 2 images ImageInvert", "inspect")).revision, 3)
  const edited = done(await send(repaired, "在节点 2 的 images 前插入 ImageInvert"))
  assert.equal(edited.revision, 4)
  assert.deepEqual(edited.graph[2].inputs.images, ["3", 0])
  assert.deepEqual(edited.graph[3], { class_type: "ImageInvert", inputs: { image: ["1", 0] } })
  assert.deepEqual(store.graph(broken.id, 2), broken.graph)
  assert.equal(store.jobs().length, 0)
})

test("多轮模型调用按目标端口插入，拒绝带新错误的最终草稿", async (t) => {
  const { app, create, send, store, comfy } = setup(true)
  t.after(() => app.close())
  t.mock.method(comfy, "catalog", async () => ({
    EmptyImage: { input: {}, output: ["IMAGE"] },
    ImageInvert: { input: { required: { image: ["IMAGE"] } }, output: ["IMAGE"] },
    SaveImage: { input: { required: { images: ["IMAGE"] } }, output_node: true },
  }))
  const args = { id: "2", field: "images" }
  const calls = [
    { name: "inspect_wiring", args },
    { name: "insert_node", args: { ...args, type: "ImageInvert" } },
    { name: "request_control", args: { name: "run" } },
    null,
    { name: "edit_input", args: { ...args, value: '["1",8]' } },
    null,
  ]
  let index = 0
  const replies: string[] = []
  t.mock.method(globalThis, "fetch", async (_: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    const last = body.messages.at(-1)
    if (last.role === "tool") replies.push(JSON.stringify(last.content))
    const call = calls[index++]
    const delta = call
      ? {
          role: "assistant",
          tool_calls: [
            {
              index: 0,
              id: "call_" + index,
              type: "function",
              function: { name: call.name, arguments: JSON.stringify(call.args) },
            },
          ],
        }
      : { role: "assistant", content: "Draft ready" }
    return new Response(
      "data: " +
        JSON.stringify({
          id: "mock",
          model: "demo",
          object: "chat.completion.chunk",
          created: 1234,
          choices: [{ index: 0, delta, finish_reason: call ? "tool_calls" : "stop" }],
        }) +
        "\n\ndata: [DONE]\n\n",
      { headers: { "content-type": "text/event-stream" } },
    )
  })
  const base = done(await send(await create(), "/demo"))
  const events = await send(base, "Invert colors on the image being saved")
  const edited = done(events)
  const last = events.at(-1)
  assert(last?.type === "done" && last.action?.name === "run")
  assert(replies[0].includes("ImageInvert") && replies[1].includes("inserted"))
  assert.deepEqual(edited.graph[2].inputs.images, ["3", 0])
  assert.equal(edited.revision, 2)
  const bad = await send(edited, "Try the other output")
  assert(bad.some((e) => e.type === "draft"))
  assert.equal(bad.at(-1)?.type, "error")
  assert.equal(index, 6)
  assert.deepEqual(store.get(edited.id), edited)
  assert.equal(store.jobs().length, 0)
})
