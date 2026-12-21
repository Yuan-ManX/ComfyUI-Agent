import test from "node:test"
import assert from "node:assert/strict"
import { build, inspect } from "../agent/workflow.ts"
import { planSampling, samplingCommand, samplingRequest, type Sampling } from "../shared/sampling.ts"

const base = build("synthetic", { mode: "agent", seed: 41, checkpoint: "fixture", steps: 30 })
const change: Sampling = { id: "5", compare: true, values: { steps: 40, cfg: 6 } }

test("采样对照保留所有原节点与连线，复用输入，单独解码并输出", () => {
  const source = structuredClone(base)
  source[8] = { class_type: "Custom", inputs: { unused: true } }
  const plan = planSampling(source, change)
  assert(plan.graph)
  for (const [id, node] of Object.entries(source)) assert.deepEqual(plan.graph[id], node)
  const [sampler, decode, output] = plan.added
  assert.equal(sampler, "9")
  assert.deepEqual({ ...base[5].inputs, steps: 40, cfg: 6 }, plan.graph[sampler].inputs)
  assert.deepEqual(plan.graph[decode].inputs, { samples: [sampler, 0], vae: ["1", 2] })
  assert.deepEqual(plan.graph[output].inputs.images, [decode, 0])
  assert.deepEqual(inspect(plan.graph), [])
  const tuned = planSampling(plan.graph, { id: sampler, compare: false, values: { seed: 0, cfg: 0 } })
  assert(tuned.graph)
  assert.equal(tuned.graph[sampler].inputs.seed, 0)
  assert.equal(tuned.graph[sampler].inputs.cfg, 0)
  assert.equal(plan.graph[sampler].inputs.seed, 41)
  assert.deepEqual(tuned.graph[5], base[5])
  assert.deepEqual(tuned.impact.downstream, [decode, output])
})

test("完整解析采样指令，多个分支不默认选择第一个", () => {
  assert.deepEqual(samplingRequest("对照 40 步，CFG 6", base), change)
  assert.deepEqual(samplingRequest(samplingCommand(change), base), change)
  assert.deepEqual(samplingRequest("#5 步数改为 40，CFG 6", base), { ...change, compare: false })
  assert.equal(samplingRequest("一排 40 步的台阶", base, "5"), undefined)
  assert.equal(samplingRequest("40 步，40 步", base, "5"), undefined)
  const multi = planSampling(base, change).graph!
  assert.equal(samplingRequest("改成 42 步", multi)?.id, "")
  assert.equal(samplingRequest("改成 42 步", multi, "8")?.id, "8")
  assert.equal(samplingRequest("#5 改成 42 步", multi, "8")?.id, "5")
})

test("拒绝错误编号、无效数值、无变化、覆盖连线和多个解码器", () => {
  for (const values of [
    { steps: 151 },
    { steps: 1.1 },
    { seed: -1 },
    { cfg: 31 },
    { steps: 30 },
    { cfg: NaN },
    { seed: 2 ** 53 },
  ])
    assert(planSampling(base, { ...change, values }).error)
  for (const id of ["999", "__proto__", "4"]) assert(planSampling(base, { ...change, id }).error)
  const graph = structuredClone(base)
  graph[5].inputs.steps = ["1", 0]
  assert(planSampling(graph, change).error)
  assert.deepEqual(graph[5].inputs.steps, ["1", 0])
  graph[5].inputs.steps = 30
  graph[8] = structuredClone(graph[6])
  assert(planSampling(graph, change).error)
  delete graph[8]
  graph[7].inputs.unknown = ["8", 0]
  assert.equal(planSampling(graph, change).added?.[0], "9")
  graph[7].inputs.images = ["4", 0]
  assert(planSampling(graph, change).error)
  graph[7].inputs.images = ["6", 0]
  delete graph[6]
  assert(planSampling(graph, change).error)
})

test("五种语言生成同一对照计划，明确目标后再应用", () => {
  for (const text of [
    "Compare #5 20, 30 and 40 steps",
    "比较 #5 20、30、40 步",
    "20、30、40ステップを比較",
    "20, 30, 40스텝 비교",
    "Comparar 20, 30 y 40 pasos",
  ]) {
    const request = samplingRequest(text, base)
    assert(request?.series)
    assert.equal(samplingCommand(request), "/compare 5 steps=20,30,40")
    assert.deepEqual(samplingRequest(samplingCommand(request), base), request)
  }
  const multi = planSampling(base, change).graph!
  assert.equal(samplingRequest("比较 CFG 4.5, 6", multi)?.id, "")
  assert.equal(samplingRequest("比较 CFG 4.5, 6", multi, "8")?.id, "8")
  assert.deepEqual(samplingRequest("Compare seeds 0,1", base)?.series, { field: "seed", points: [0, 1] })
  for (const text of [
    "20, 30 steps on a staircase",
    "Compare photos of 20, 30 steps",
    "/compare 5 cfg=5,,6",
    "/compare 5 steps=10,20 cfg=5,6",
    "/tune 5 steps=20,30",
  ])
    assert.equal(samplingRequest(text, base), undefined)
})

test("多组对照保留原节点、复用原值并拒绝不完整计划", () => {
  const source = structuredClone(base)
  source[8] = { class_type: "Custom", inputs: { image: ["6", 0] } }
  const seriesPlan = (points: number[], field: "steps" | "cfg" = "steps") =>
    planSampling(source, { id: "5", compare: true, values: {}, series: { field, points } })
  const plan = seriesPlan([20, 30, 40])
  assert(plan.graph)
  assert.equal(Object.keys(plan.graph).length, 14)
  assert.deepEqual(
    plan.rows.map((row) => row.output),
    ["11", "7", "14"],
  )
  for (const row of plan.rows)
    assert.deepEqual(plan.graph[row.sampler].inputs, { ...base[5].inputs, steps: row.value })
  for (const [id, node] of Object.entries(source)) assert.deepEqual(plan.graph[id], node)
  for (const points of [[1], [20, 20], [10, 20, 151], [1, 2, 3, 4, 5, 6, 7]])
    assert(!seriesPlan(points).graph)
  const seeds = planSampling(source, samplingRequest("Compare seeds 0, 1, 2, 3, 4, 41", source)!)
  assert(seeds.graph)
  assert.equal(seeds.added.length, 15)
  assert.equal(new Set(seeds.added).size, 15)
  assert.deepEqual(
    seeds.rows.map((r) => seeds.graph[r.sampler].inputs.seed),
    [0, 1, 2, 3, 4, 41],
  )
  const cfg = seriesPlan([0, 4.5, 7], "cfg")
  assert(cfg.graph)
  assert.deepEqual(
    cfg.rows.map((r) => cfg.graph[r.sampler].inputs.cfg),
    [0, 4.5, 7],
  )
  source[5].inputs.cfg = ["1", 0]
  assert(!seriesPlan([4, 5], "cfg").graph)
  assert.equal(Object.keys(source).length, 8)
})

test("图生图沿用原图和降噪强度，保留原始设置", () => {
  const source = build("synthetic", { mode: "agent", image: "fixture", seed: 100, steps: 25 })
  const plan = planSampling(source, change)
  assert(plan.graph)
  const branch = plan.graph[plan.added[0]]
  assert.deepEqual(branch.inputs.latent_image, ["4", 0])
  assert.equal(branch.inputs.denoise, 0.65)
  assert.deepEqual(plan.graph[9], source[9])
})
