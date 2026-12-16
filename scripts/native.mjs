import assert from "node:assert/strict"
import { chromium } from "playwright-core"
import { existsSync } from "node:fs"
if (existsSync(".env")) process.loadEnvFile(".env")
const base = "http://localhost:4000"
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" })
let id
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  if (process.env.APP_TOKEN)
    await page.addInitScript((key) => sessionStorage.setItem("access", key), process.env.APP_TOKEN)
  page.setDefaultTimeout(18000)
  page.on("pageerror", () => console.error("Native canvas error"))
  const click = (name) => page.getByRole("button", { name, exact: true }).first().click()
  await page.goto(base)
  const synced = () =>
    page.locator(".native-state").filter({ hasText: "已同步" }).waitFor({ timeout: 30000 })
  await synced()
  const frame = page.frames().find((f) => f.parentFrame())
  const graph = () => frame.evaluate(async () => (await window.comfyAPI.app.app.graphToPrompt()).output)
  assert.equal((await graph())[5].inputs.steps, 30)
  await frame.waitForFunction(() => window.comfyAPI.app.app.canvas.low_quality === false)
  console.log("Native default canvas passed")
  async function send(text, revision) {
    const created =
      !id &&
      page.waitForResponse((r) => r.url().endsWith("/sessions") && r.request().method() === "POST")
    await page.getByLabel("创作描述").fill(text)
    await click("发送")
    if (created) id = (await (await created).json()).id
    await page
      .locator(".engine span")
      .filter({ hasText: "v" + revision })
      .waitFor()
    await synced()
  }
  await send("/demo", 1)
  await send("/set 1 width 320", 2)
  assert.equal((await graph())[1].inputs.width, 320)
  await send('/add 3 ImageInvert {"image":["1",0]}', 3)
  await send("/connect 3 0 2 images", 4)
  assert.deepEqual((await graph())[2].inputs.images, ["3", 0])
  console.log("Agent node edits and rewiring passed")
  const submitted = page.waitForResponse((r) => r.url().endsWith("/jobs/native"))
  await frame.evaluate(() => window.comfyAPI.app.app.queuePrompt(0, 1))
  const result = await submitted
  assert(result.ok(), await result.text())
  const job = await result.json()
  assert.equal(job.session, id)
  await page.locator(".feed .media img").first().waitFor()
  await click("作品库")
  await page
    .locator("dialog")
    .getByRole("button", { name: "查看 v" + job.revision, exact: true })
    .first()
    .click()
  await page.locator("dialog .revision-list button").filter({ hasText: "v1" }).first().click()
  page.once("dialog", (d) => d.accept())
  await click("另存为新版本")
  await page
    .locator(".engine span")
    .filter({ hasText: "v" + (job.revision + 1) })
    .waitFor()
  await synced()
  assert.equal((await graph())[1].inputs.width, 256)
  console.log("Native job, gallery and revision restore passed")
  await frame.evaluate(() => {
    const { app } = window.comfyAPI.app
    app.graph.beforeChange()
    app.graph.getNodeById(1).widgets.find((w) => w.name === "width").value = 384
    app.graph.afterChange()
    window.comfyAPI.api.api.dispatchCustomEvent("graphChanged")
  })
  await page.locator(".native-state").filter({ hasText: "画布已修改" }).waitFor()
  await page.getByLabel("创作描述").fill("/set 1 width 448")
  await click("发送")
  await page.getByText("请先点击「读取到 Agent」保存原生画布修改").waitFor()
  assert.equal((await graph())[1].inputs.width, 384)
  const pulled = page.waitForResponse(
    (r) => r.url().endsWith("/graph") && r.request().method() === "PUT",
  )
  await click("读取到 Agent")
  assert.equal((await (await pulled).json()).graph[1].inputs.width, 384)
  await synced()
  console.log("Manual edit protection passed")
} finally {
  if (id)
    await fetch(base + "/api/sessions/" + id, {
      method: "DELETE",
      headers: {
        "x-comfy-agent": "1",
        ...(process.env.APP_TOKEN ? { Authorization: "Bearer " + process.env.APP_TOKEN } : {}),
      },
    })
  await browser.close()
}
