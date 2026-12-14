import test from "node:test"
import assert from "node:assert/strict"
import { build, inspect, checkpoints } from "../agent/workflow.ts"
import { Store } from "../api/data/store.ts"
import { config } from "../api/config.ts"
import { graph, options } from "../api/schema.ts"
import { mkdtempSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"

test("图生图输入与参数边界", () => {
  const g = build("prompt", {
    mode: "agent",
    checkpoint: "test",
    image: "comfy-agent/test.png",
    width: 768,
    steps: 30,
    seed: 0,
  })
  assert.equal(g["4"].class_type, "VAEEncode")
  assert.equal(g["9"].inputs.width, 768)
  assert.equal(g["5"].inputs.seed, 0)
  assert.deepEqual(inspect(g), [])
  assert(!options.safeParse({ height: 5121 }).success)
  assert(!options.safeParse({ image: "../file.png" }).success)
  assert(!graph.safeParse({ nodes: [], links: [] }).success)
  assert(!graph.safeParse({ constructor: { class_type: "Custom", inputs: {} } }).success)
  assert.deepEqual(
    checkpoints({
      CheckpointLoaderSimple: { input: { required: { ckpt_name: ["COMBO", { options: ["foo"] }] } } },
    }),
    ["foo"],
  )
})
test("检测循环、无效输出、缺失输入及端口类型", () => {
  const g = build("x")
  g["1"].inputs.vae = ["6", 0]
  g["3"].inputs.clip = ["missing", 0]
  const issues = inspect(g, {
    KSampler: { input: { required: { steps: ["INT", { max: 2 }], missing: ["IMAGE"] } } },
    CheckpointLoaderSimple: { input: {}, output: ["MODEL", "CLIP", "VAE"] },
    CLIPTextEncode: { input: { required: { clip: ["BAD"] } } },
  })
  for (const str of ["循环", "不存在", "越界", "缺少", "收到 CLIP", "输出节点"])
    assert(
      issues.some((i) => i.includes(str)),
      str,
    )
})
test("重开数据库保留消息与版本，旧写入冲突不覆盖", () => {
  const path = join(mkdtempSync(join(tmpdir(), "comfy-store-")), "db.sqlite")
  const a = new Store(path)
  const { id } = a.create()
  a.save(id, 0, build("sun"), "sun", { text: "ok", tools: ["create"] })
  assert.throws(() => a.save(id, 0, build("moon"), "moon"), /已更新/)
  a.close()
  const b = new Store(path)
  assert.equal(b.get(id).messages.length, 2)
  assert.equal(b.graph(id, 1)["2"].inputs.text, "sun")
  b.remove(id)
  assert.deepEqual(b.versions(id), [])
  b.close()
})
test("远程监听要求访问令牌与明确来源", () => {
  assert.throws(() => config({ WEB_HOST: "0.0.0.0" }))
  assert.throws(() => config({ COMFY_URL: "file:///" }))
  assert.equal(
    config({
      WEB_HOST: "0.0.0.0",
      PUBLIC_ORIGIN: "https://studio.example.org",
      APP_TOKEN: "a".repeat(32),
    }).host,
    "0.0.0.0",
  )
})
