import assert from "node:assert/strict"
import test from "node:test"
import { command } from "../agent/node-ops.ts"
import { build } from "../agent/workflow.ts"
import { local } from "../agent/local.ts"
import { workspace } from "../agent/tools.ts"
import { Comfy } from "../api/services/comfy.ts"
import { config } from "../api/config.ts"

test("Node commands preserve the previous version, reconnect and detach downstream inputs", () => {
  const g = build("night")
  const updated = command(g, "/set 5 steps 31")
  assert.equal(updated[5].inputs.steps, 31)
  assert.equal(g[5].inputs.steps, 24)
  const inserted = command(updated, '/add 8 ImageInvert {"image":["6",0]}')
  const connected = command(inserted, "/connect 8 0 7 images")
  assert.deepEqual(connected[7].inputs.images, ["8", 0])
  const removed = command(connected, "/remove 8")
  assert.equal(removed[7].inputs.images, null)
  for (const bad of [
    "/add 1 KSampler {}",
    "/set 5 __proto__ 7",
    "/connect 2 0 2 clip",
    "/connect 80 0 2 clip",
    "/remove 34",
  ])
    assert.throws(() => command(g, bad))
})
test("Inspection mode excludes node mutations", async () => {
  const g = build("night"),
    comfy = new Comfy(config({}))
  const options = { mode: "inspect" as const }
  const result = await local(g, { text: "/remove 1", revision: 1, options }, comfy, () => {})
  assert.equal(result.graph, undefined)
  assert(
    !workspace(g, options, comfy).tools.some((t) =>
      ["edit_input", "remove_node", "add_node"].includes(t.name),
    ),
  )
})

test("模型和图片仅使用本轮代号，Agent 修改参数和连线后还原本地资源", async (t) => {
  const checkpoint = "sample.safetensors",
    image = "example.png"
  const options = { mode: "agent" as const, checkpoint, image }
  const graph = build("lake", options)
  const comfy = new Comfy(config({}))
  t.mock.method(comfy, "models", async () => [checkpoint])
  t.mock.method(comfy, "catalog", async () => ({
    LoadImage: { input: { required: { image: [[image], { default: image }] } } },
  }))
  const work = workspace(graph, options, comfy)
  async function invoke(name: string, args: Record<string, string> = {}) {
    const result = await work.tools.find((v) => v.name === name)!.execute("id", args)
    const part = result.content[0]
    assert(part.type === "text")
    assert(!part.text.includes(checkpoint) && !part.text.includes(image))
    return JSON.parse(part.text)
  }
  const view = await invoke("read_graph")
  assert.equal(view[1].inputs.ckpt_name, work.controls.checkpoint)
  assert.equal(view[8].inputs.image, work.controls.image)
  assert.equal((await invoke("models"))[0], work.controls.checkpoint)
  assert.equal((await invoke("nodes", { query: "LoadImage" })).input.required.image[0], "COMBO")
  assert.notEqual(work.controls.image, workspace(graph, options, comfy).controls.image)
  await assert.rejects(
    invoke("edit_input", { id: "2", field: "text", value: JSON.stringify(work.controls.image) }),
  )
  view[5].inputs.steps = 33
  view[7].inputs.images = ["9", 0]
  await invoke("replace_graph", { json: JSON.stringify(view) })
  const final = work.changes()!
  assert.equal(final[1].inputs.ckpt_name, checkpoint)
  assert.equal(final[8].inputs.image, image)
  assert.deepEqual(final[2]._meta, graph[2]._meta)
  assert.equal(final[5].inputs.steps, 33)
  assert.deepEqual(final[7].inputs.images, ["9", 0])
  assert.deepEqual(graph[7].inputs.images, ["6", 0])
})
