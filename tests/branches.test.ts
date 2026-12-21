import { test } from "node:test"
import assert from "node:assert/strict"
import { branchCommand, branchRequest, planBranchPrompt, promptPath } from "../shared/branch-prompt.ts"
import { offlineNodes } from "../shared/starter.ts"
import { outputBranches, selectOutputs } from "../shared/branches.ts"
import { parseControl } from "../shared/controls.ts"
import { build } from "../agent/workflow.ts"
import { planSampling } from "../shared/sampling.ts"
import { workspace } from "../agent/tools.ts"
import { Comfy } from "../api/services/comfy.ts"
import { config } from "../api/config.ts"

function example() {
  const original = build("mountains", { mode: "agent", steps: 30 })
  const plan = planSampling(original, { id: "5", compare: true, values: { steps: 45 } })
  assert(plan.graph)
  return { original, graph: plan.graph }
}

test("独立分支与共享节点分别标注受影响的图像输出", () => {
  const { original, graph } = example()
  const changed = outputBranches(graph, original)
  assert.deepEqual(
    changed.map((b) => b.id),
    ["7", "10"],
  )
  assert.deepEqual(changed[0].changed, [])
  assert.deepEqual(changed[1].changed, ["10", "9", "8"])
  const edited = structuredClone(graph)
  edited[5]._meta = { title: "标题" }
  edited[8].inputs = Object.fromEntries(Object.entries(edited[8].inputs).reverse())
  assert(outputBranches(edited, graph).every((b) => !b.changed.length))
  edited[2].inputs.text = "forest"
  assert.deepEqual(
    outputBranches(edited, graph).map((b) => b.changed),
    [["2"], ["2"]],
  )
  edited[10].inputs.images = ["6", 0]
  assert.deepEqual(outputBranches(edited, graph)[1].changed, ["10", "2"])
})

test("运行计划只取目标的上游闭包，保留连线和完整工作流", () => {
  const { graph } = example()
  const snapshot = structuredClone(graph)
  const plan = selectOutputs(graph, ["10"])
  assert(plan)
  assert.equal(plan.skipped, 3)
  assert.deepEqual(Object.keys(plan.graph), ["1", "2", "3", "4", "8", "9", "10"])
  assert.deepEqual(plan.graph[9].inputs.samples, ["8", 0])
  const all = selectOutputs(graph, ["7", "10"])
  assert.deepEqual(all?.shared, new Set(["1", "2", "3", "4"]))
  assert.deepEqual(all?.graph, graph)
  for (const targets of [[], ["10", "10"], ["7", "4"], ["777"]])
    assert.equal(selectOutputs(graph, targets), undefined)
  assert.deepEqual(graph, snapshot)
})

test("输出编号支持子图，遍历有环分支仍可结束并交给工作流校验", () => {
  const graph = {
    "1": { class_type: "Example", inputs: { x: ["2", 0] } },
    "2": { class_type: "Example", inputs: { x: ["1", 0], y: ["missing", 0] } },
    "3:1": { class_type: "PreviewImage", inputs: { images: ["1", 0] } },
  }
  assert.deepEqual(outputBranches(graph)[0].nodes, ["3:1", "1", "2"])
  assert.deepEqual(selectOutputs(graph, ["3:1"])?.graph, graph)
})

test("中英文运行指令与模型工具均提出分支选择，等待用户确认", async () => {
  for (const text of ["只运行输出 #10", "/run 10", "run output #10"])
    assert.deepEqual(parseControl(text), { name: "run", arg: "10" })
  assert.deepEqual(parseControl("只跑改动的分支"), { name: "run", arg: "changed" })
  assert.equal(parseControl("/run #7, #10")?.arg, "7,10")
  assert.equal(parseControl("画一张只跑改动的分支的示意图"), undefined)
  const { graph, original } = example()
  const work = workspace(graph, { mode: "agent" }, new Comfy(config({})), undefined, () => original)
  async function ask(name: string, args: object) {
    const reply = await work.tools.find((t) => t.name === name)!.execute("fixture", args)
    const part = reply.content[0]
    assert(part.type === "text")
    return JSON.parse(part.text)
  }
  const report = await ask("inspect_outputs", {})
  assert.equal(report.outputs[1].changed, 3)
  assert.deepEqual(report.outputs[1].promptSides, ["positive", "negative"])
  assert((await ask("request_control", { name: "branch", arg: "10" })).requiresUser)
  assert.deepEqual(work.proposal(), { name: "branch", arg: "10" })
  assert((await ask("request_control", { name: "branch", arg: "8" })).error)
  assert.equal(work.changes(), undefined)
  assert.deepEqual(report.outputs[1].samplers, ["8"])
  assert((await ask("request_control", { name: "run", arg: "8" })).error)
  assert((await ask("request_control", { name: "run", arg: "10" })).requiresUser)
  assert.deepEqual(work.proposal(), { name: "run", arg: "10" })
  assert.equal(work.changes(), undefined)
})

test("按输出隔离共享节点，保留模型与其他输出，跳过悬空来源编号", () => {
  const { graph } = example()
  const snapshot = structuredClone(graph)
  const request = branchRequest("/prompt 10 snow")!
  const plan = planBranchPrompt(graph, request)
  assert(plan.graph)
  assert.deepEqual(graph, snapshot)
  assert.deepEqual(plan.copies, [{ from: "2", to: "11" }])
  assert.deepEqual(plan.path, ["10", "9", "8", "11"])
  assert.equal(promptPath(plan.graph, "7", "positive")?.text, "mountains")
  assert.equal(promptPath(plan.graph, "10", "positive")?.text, "snow")
  assert.deepEqual(plan.graph[1], graph[1])
  assert.deepEqual(plan.graph[8].inputs.negative, graph[8].inputs.negative)
  assert.deepEqual(
    outputBranches(plan.graph, graph)
      .filter((b) => b.changed.length)
      .map((b) => b.id),
    ["10"],
  )
  graph[10].inputs.images = ["6", 0]
  graph[9].inputs.unused = ["11", 0]
  const nested = planBranchPrompt(graph, request)
  assert(nested.graph)
  assert.deepEqual(nested.path, ["10", "12", "13", "14"])
  for (const id of ["2", "5", "6", "7", "9"]) assert.deepEqual(nested.graph[id], graph[id])
  graph[10].inputs.images = ["9", 0]
  graph[9].inputs.samples = ["5", 0]
  const sampler = planBranchPrompt(graph, request)
  assert.deepEqual(sampler.path, ["10", "9", "12", "13"])
})

test("同一节点同时使用两路输入时区分端口，非标准路径不直接写入", () => {
  const g = build("mountains")
  g[5].inputs.negative = ["2", 0]
  const request = branchRequest("/negative 7 rain")!
  const plan = planBranchPrompt(g, request)
  assert(plan.graph)
  assert.deepEqual(plan.graph[5].inputs.positive, ["2", 0])
  assert.deepEqual(plan.graph[5].inputs.negative, ["8", 0])
  assert.equal(plan.graph[8].inputs.text, "rain")
  assert(!planBranchPrompt(plan.graph, request).graph)
  g[6].class_type = "Custom"
  assert(!planBranchPrompt(g, request).graph)
  g[6].class_type = "VAEDecode"
  g[2].inputs.text = ["1", 1]
  assert(!planBranchPrompt(g, request).graph)
})

test("五种语言都需要明确指定输出，保留多行提示词", () => {
  for (const input of [
    "只改输出 #10 的提示词：snow",
    "Output #10 prompt: snow",
    "出力 #10 のプロンプト：snow",
    "출력 #10 프롬프트: snow",
    "Salida #10 prompt: snow",
  ]) {
    assert.equal(branchCommand(branchRequest(input)!), "/prompt 10 snow")
  }
  assert.equal(branchRequest("an output 10 prompt: a lighthouse"), undefined)
  assert.equal(branchRequest("/prompt 7 snow\nmoon")?.text, "snow\nmoon")
  const nodes = offlineNodes()
  assert.equal(nodes.ImageScale.image, null)
  assert.equal(nodes.KSampler.positive, null)
  assert.equal(nodes.LoadImage.image, "")
})
