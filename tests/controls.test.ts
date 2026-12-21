import test from "node:test"
import assert from "node:assert/strict"
import { action, parseControl, nodeInstruction, removesNode, controlNames } from "../shared/controls.ts"
import { workspace } from "../agent/tools.ts"
import { build } from "../agent/workflow.ts"
import { Comfy } from "../api/services/comfy.ts"
import { config } from "../api/config.ts"

test("本机指令匹配操作意图并解析节点参数", () => {
  for (const name of controlNames) {
    const arg = name === "focus" || name === "branch" || name === "restore" ? " 3" : ""
    assert.equal(parseControl("/" + name + arg)?.name, name)
  }
  assert.equal(parseControl("/branch"), undefined)
  assert.deepEqual(parseControl("/branch 8:7"), { name: "branch", arg: "8:7" })
  assert.deepEqual(parseControl("帮我定位节点 #5"), { name: "focus", arg: "5" })
  assert.deepEqual(parseControl("恢复到 v2"), { name: "restore", arg: "2" })
  assert.deepEqual(parseControl("安装插件"), { name: "install" })
  assert.equal(parseControl("一台运行工作流的电脑"), undefined)
  assert.equal(action("execute", "Comfy.QueuePrompt"), undefined)
  assert.equal(action("restore", "0"), undefined)
  assert.equal(action("run", "now"), undefined)
  assert.equal(nodeInstruction("把节点 1 的输出 0 接到节点 3 的 image"), "/connect 1 0 3 image")
  assert.equal(nodeInstruction("修改节点 1 的 width 为 512"), "/set 1 width 512")
  assert.equal(nodeInstruction("复制节点 3 到 8"), "/copy 3 8")
  assert.equal(nodeInstruction("断开节点 3 的 image"), "/disconnect 3 image")
  assert.equal(nodeInstruction("节点 2 的 text 设为 清晨"), '/set 2 text "清晨"')
  assert.equal(nodeInstruction("删除节点 1"), "/remove 1")
  assert(removesNode('/batch ["/set 5 cfg 7","/remove 2"]'))
})

test("工具读取节点选项、编辑参数并提议待确认操作", async (t) => {
  const comfy = new Comfy(config({}))
  const graph = build("test")
  graph[8] = { class_type: "Plugin", inputs: { preset: "" } }
  const local = "local-preset.bin"
  t.mock.method(comfy, "catalog", async () => ({
    Plugin: {
      input: {
        required: {
          preset: ["COMBO", { options: [local] }],
        },
      },
    },
  }))
  const work = workspace(graph, { mode: "agent" }, comfy)
  const read = workspace(graph, { mode: "inspect" }, comfy)
  async function invoke(w: typeof work, name: string, args: object = {}) {
    const response = await w.tools.find((t) => t.name === name)!.execute("test", args)
    const item = response.content[0]
    assert(item.type === "text")
    return JSON.parse(item.text)
  }
  assert.deepEqual(await comfy.choices("Plugin", "preset"), [local])
  const choice = await invoke(work, "input_choices", { type: "Plugin", field: "preset" })
  await invoke(work, "edit_input", {
    id: "8",
    field: "preset",
    value: JSON.stringify(choice.options[0]),
  })
  assert.equal(work.changes()![8].inputs.preset, local)
  assert.equal((await invoke(work, "read_graph", { id: "8" })).inputs.preset, choice.options[0])
  assert((await invoke(work, "request_control", { name: "run" })).pending)
  assert.deepEqual(work.proposal(), { name: "run" })
  assert((await invoke(read, "request_control", { name: "restart" })).error)
  assert.equal(read.proposal(), undefined)
  assert(!read.tools.some((t) => t.name === "batch_edit"))
  assert.deepEqual((await invoke(work, "inspect_branch", { id: "5" })).ends, ["7"])
})

test("大型工作流读取分页且没有截断节点 JSON", async () => {
  const graph = Object.fromEntries(
    Array.from({ length: 200 }, (_, id) => [
      id,
      { class_type: "Test", inputs: { text: "x".repeat(130) } },
    ]),
  )
  const work = workspace(graph, { mode: "inspect" }, new Comfy(config({})))
  const read = work.tools.find((t) => t.name === "read_graph")!
  let offset: number | null = 0
  const collected = {}
  while (offset !== null) {
    const part = (await read.execute("read", { offset })).content[0]
    assert(part.type === "text")
    const data = JSON.parse(part.text)
    Object.assign(collected, data.nodes)
    assert(data.nextOffset === null || data.nextOffset > offset)
    offset = data.nextOffset
  }
  assert.deepEqual(collected, graph)
})
