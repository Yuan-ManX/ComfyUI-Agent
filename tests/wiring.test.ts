import test from "node:test"
import assert from "node:assert/strict"
import { planRepairs, applyRepairs, insertTransform } from "../agent/wiring.ts"
import { workspace } from "../agent/tools.ts"
import { Comfy } from "../api/services/comfy.ts"
import { config } from "../api/config.ts"
import type { Catalog } from "../agent/workflow.ts"
import type { Graph } from "../shared/types.ts"
import { nodeInstruction, parseControl } from "../shared/controls.ts"

const catalog: Catalog = {
  Source: { input: {}, output: ["MASK", "IMAGE"] },
  Filter: {
    input: { required: { image: ["IMAGE"], strength: ["FLOAT", { default: 0.5, min: 0, max: 1 }] } },
    output: ["MASK", "IMAGE"],
  },
  Pair: { input: { required: { a: ["IMAGE"], b: ["IMAGE"] } }, output: ["IMAGE"] },
  SaveImage: { input: { required: { images: ["IMAGE"] } }, output_node: true },
}
const source = () => ({ class_type: "Source", inputs: {} })
const output = (images: unknown) => ({ class_type: "SaveImage", inputs: { images } })
const filter = (image: unknown) => ({ class_type: "Filter", inputs: { image, strength: 0.1 } })

test("repair uses the previous slot, ignores downstream nodes and keeps unrelated branches intact", () => {
  const graph: Graph = {
    1: source(),
    2: source(),
    3: filter(["2", 0]),
    4: filter(["3", 1]),
    5: output(["4", 1]),
    6: output(["1", 1]),
  }
  const before = structuredClone(graph)
  const previous = { ...graph, 3: filter(["2", 1]) }
  assert.equal(planRepairs(graph, catalog).ports[0].suggested, undefined)
  const { ports } = planRepairs(graph, catalog, previous)
  assert.equal(ports.length, 1)
  assert.equal(ports[0].reason, "type")
  assert.equal(ports[0].suggested, 0)
  assert.deepEqual(
    ports[0].sources.map((s) => s.source),
    ["2", "1"],
  )
  assert.deepEqual(ports[0].outputs, ["5"])
  const choice = { node: "3", field: "image", source: "2", slot: 1 }
  assert.deepEqual(applyRepairs(graph, catalog, [choice], previous), { draft: previous, remaining: 0 })
  assert.equal(applyRepairs(graph, catalog, [choice, choice]), undefined)
  assert.deepEqual(graph, before)
})

test("repair distinguishes missing inputs, absent sources and stale slots, avoids ambiguous pairs", () => {
  const graph: Graph = {
    1: source(),
    2: { class_type: "Pair", inputs: { a: null } },
    3: output(["9", 0]),
    4: output(["1", 8]),
  }
  const { ports } = planRepairs(graph, catalog)
  assert.deepEqual(
    ports.map((p) => p.reason),
    ["missing", "missing", "dangling", "slot"],
  )
  assert.deepEqual(
    ports.slice(0, 2).map((p) => p.suggested),
    [undefined, undefined],
  )
  assert.equal(
    planRepairs({ 1: source(), 2: { class_type: "Pair", inputs: { a: null } } }, catalog).ports[0]
      .suggested,
    undefined,
  )
  assert.equal(
    planRepairs({ 1: source(), 2: { class_type: "Pair", inputs: { a: ["1", 1] } } }, catalog).ports[0]
      .suggested,
    undefined,
  )
  assert.equal(
    applyRepairs(graph, catalog, [{ node: "4", field: "images", source: "1", slot: 1 }])?.remaining,
    3,
  )
})

test("simultaneous rewires cannot introduce a cycle", () => {
  const graph: Graph = { 1: filter(null), 2: filter(null), 3: output(["1", 1]) }
  const a = { node: "1", field: "image", source: "2", slot: 1 }
  const b = { node: "2", field: "image", source: "1", slot: 1 }
  assert(applyRepairs(graph, catalog, [a]))
  assert(applyRepairs(graph, catalog, [b]))
  assert.equal(applyRepairs(graph, catalog, [a, b]), undefined)
})

test("tools find and insert an inline transform without redirecting a sibling or a dangling source", async (t) => {
  const graph: Graph = { 1: source(), 2: output(["1", 1]), 3: output(["1", 1]), 4: output(["5", 1]) }
  const comfy = new Comfy(config({}))
  t.mock.method(comfy, "catalog", async () => catalog)
  const work = workspace(graph, { mode: "agent" }, comfy)
  const call = async (name: string, args: object) => {
    const part = (await work.tools.find((t) => t.name === name)!.execute("test", args)).content[0]
    assert(part.type === "text")
    return JSON.parse(part.text)
  }
  const args = { id: "2", field: "images" }
  assert.deepEqual((await call("inspect_wiring", args)).classes, ["Filter"])
  assert.deepEqual(await call("nodes", { query: "", accepts: "IMAGE", produces: "MASK" }), ["Filter"])
  assert.equal((await call("inspect_repairs", {})).ports[0].node, "4")
  assert.equal(insertTransform(graph, catalog, "2", "images", "Pair"), undefined)
  await call("request_control", { name: "repair" })
  assert.equal((await call("insert_node", { ...args, type: "Filter" })).inserted, "6")
  assert.deepEqual(work.changes(), {
    ...graph,
    2: output(["6", 1]),
    6: { class_type: "Filter", inputs: { image: ["1", 1], strength: 0.5 } },
  })
  assert.equal(work.proposal(), undefined)
  assert.deepEqual(graph[2], output(["1", 1]))
})

test("inline edits honor the selected node and never silently infer an ID", () => {
  assert.equal(
    nodeInstruction("在选中节点的 images 前插入 ImageInvert", "2"),
    "/insert 2 images ImageInvert",
  )
  assert.equal(
    nodeInstruction("Insert ImageInvert before selected.images", "2"),
    "/insert 2 images ImageInvert",
  )
  assert.equal(
    nodeInstruction("Insert ImageInvert before #4.images", "2"),
    "/insert 4 images ImageInvert",
  )
  assert.equal(nodeInstruction("Insert ImageInvert before selected.images"), "/insert")
})

test("repair intent stays local in all studio languages", () => {
  for (const text of [
    "修复工作流的连线",
    "Repair links",
    "接続を修復",
    "연결 복구",
    "Reparar conexiones",
  ])
    assert.equal(parseControl(text)?.name, "repair")
})
