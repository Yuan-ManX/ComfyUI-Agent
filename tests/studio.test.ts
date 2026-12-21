import { traceImpact } from "../shared/impact.ts"
import { batch, command } from "../agent/node-ops.ts"
import { test } from "node:test"
import assert from "node:assert/strict"
import { build, inspect } from "../agent/workflow.ts"
import {
  tunableInputs,
  tuningPlan,
  changeSummary,
  editableFields,
  instructionLabel,
} from "../web/src/workflow-tools.ts"

test("工作台展示可编辑参数，摘要列出参数和连线变化", () => {
  const graph = build("sample", { mode: "agent", checkpoint: "example.safetensors", steps: 30 })
  assert.deepEqual(editableFields(graph[1]), [])
  assert.deepEqual(editableFields(graph[2]), ["text"])
  assert.equal(editableFields(graph[5])[0], "steps")
  const next = structuredClone(graph)
  next[5].inputs.steps = 36
  next[1].inputs.ckpt_name = "other.safetensors"
  next[2].inputs.text = "sunrise"
  next[7].inputs.images = ["9", 0]
  const changes = changeSummary(graph, next)
  assert.equal(changes.length, 4)
  assert(changes.some((c) => c.id === "5" && c.detail === "30 → 36"))
  assert(changes.some((c) => c.id === "7" && c.detail === "#6 [0] → #9 [0]"))
  assert.equal(changeSummary(next, next).length, 0)
})

test("模型未选时诊断只显示一次缺少模型", () => {
  const issues = inspect(build("sample"), {
    CheckpointLoaderSimple: { input: { required: { ckpt_name: [[]] } } },
  })
  assert.equal(issues.filter((v) => v.startsWith("1 · ")).length, 1)
})

test("影响分析按连线去重，跳过无关分支，遇到循环可退出", () => {
  const graph = build("synthetic")
  graph[8] = { class_type: "PreviewImage", inputs: { images: ["6", 0], other: ["6", 1] } }
  graph[9] = { class_type: "Custom", inputs: { value: "unrelated" } }
  assert.deepEqual(traceImpact(graph, ["5"]), {
    direct: ["6"],
    downstream: ["6", "7", "8"],
    ends: ["7", "8"],
  })
  assert.deepEqual(traceImpact(graph, ["5", "6", "5"]).downstream, ["7", "8"])
  graph[5].inputs.loop = ["7", 0]
  assert.deepEqual(traceImpact(graph, ["5"]).ends, ["8"])
  assert.deepEqual(traceImpact(graph, ["99"]).downstream, [])
  assert.deepEqual(traceImpact(graph, ["9"]).downstream, [])
})

test("单项恢复只还原目标数字参数，保留画幅、输入和连线", () => {
  const before = build("draft", { mode: "agent", steps: 24, width: 768 })
  const after = structuredClone(before)
  after[5].inputs.steps = 40
  after[4].inputs.width = 1024
  after[2].inputs.text = "updated"
  after[1].inputs.custom = 11
  before[1].inputs.custom = 12
  const changes = changeSummary(before, after)
  const commandText = changes.find((c) => c.id === "5")?.restore
  assert.equal(commandText, "/set 5 steps 24")
  assert.equal(changes.filter((c) => c.restore).length, 2)
  const result = command(after, commandText)
  const expected = structuredClone(after)
  expected[5].inputs.steps = 24
  assert.deepEqual(result, expected)
  assert.equal(after[5].inputs.steps, 40)
})

test("尺寸批量调整只展示目标节点和宽高，其他批量编辑不显示原始内容", () => {
  assert.equal(
    instructionLabel('/batch ["/set 4 width 1280","/set 4 height 720"]'),
    "#4　Size → 1280 × 720",
  )
  assert.equal(
    instructionLabel('/batch ["/set 4 width 1280","/set 9 height 720"]'),
    "Batch workflow edit",
  )
  assert.equal(instructionLabel('/batch ["/set 2 text synthetic"]'), "Batch workflow edit")
})

test("调参一次提交多个节点，保留连线和未选内容", () => {
  const graph = build("sample", { mode: "agent", steps: 30, cfg: 7 })
  const initial = structuredClone(graph)
  const prompt = 'test "phrase"\n/set 5 steps 98'
  const plan = tuningPlan(graph, { "5.steps": "36", "5.cfg": "0", "2.text": prompt, "4.width": "832" })
  assert.equal(plan.problem, "")
  assert.equal(plan.changes.length, 4)
  assert.deepEqual(plan.affected, ["6", "7"])
  assert.equal(instructionLabel(plan.command), "Batch workflow edit")
  assert(plan.command.startsWith("/batch "))
  const edited = batch(graph, JSON.parse(plan.command.slice(7)))
  const expected = structuredClone(initial)
  expected[2].inputs.text = prompt
  expected[4].inputs.width = 832
  expected[5].inputs.steps = 36
  expected[5].inputs.cfg = 0
  assert.deepEqual(edited, expected)
  assert.deepEqual(graph, initial)
})

test("调参跳过已连线输入，拒绝过期、无效和超长的整组修改", () => {
  const graph = build("sample", { mode: "agent", steps: 30 })
  graph[8] = { class_type: "Example", inputs: { text: "example", seed: ["5", 0] } }
  const visible = tunableInputs(graph)
  assert(!visible.some((n) => ["1", "8"].includes(n.id)))
  assert.equal(tuningPlan(graph, { "5.steps": "30.0" }).command, "")
  for (const [field, value] of Object.entries({
    "8.seed": "0",
    "8.text": "x",
    "1.ckpt_name": "x",
    "5.steps.extra": "1",
    "5.cfg": "-1",
    "4.width": "0",
    "4.batch_size": "2.1",
    "5.seed": "9007199254740992",
    "5.denoise": "1.1",
    "2.text": "a".repeat(12000),
  })) {
    const plan = tuningPlan(graph, { "5.steps": "48", [field]: value })
    assert(plan.problem)
    assert.equal(plan.command, "")
  }
  for (const raw of ["", "0", "151", "1.5", "Infinity"]) {
    const plan = tuningPlan(graph, { "5.steps": raw })
    assert(plan.problem)
    assert.equal(plan.command, "")
    assert.equal(plan.changes.length, 1)
  }
})
