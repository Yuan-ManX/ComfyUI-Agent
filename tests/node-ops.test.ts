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
