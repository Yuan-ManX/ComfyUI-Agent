import assert from "node:assert/strict"
import { chromium } from "playwright-core"
import { existsSync } from "node:fs"
if (existsSync(".env")) process.loadEnvFile(".env")
const base = "http://localhost:6100"
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" })
let id
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  const canvas = "http://localhost:7100/canvas/"
  const isStudioRequest = (url) =>
    !/^https?:/.test(url) || url.startsWith(base + "/") || url.startsWith(canvas)
  let outsideRequests = 0
  page.on("request", (request) => {
    if (!isStudioRequest(request.url())) outsideRequests++
  })
  page.on("websocket", (socket) => {
    if (!socket.url().startsWith(canvas.replace("http:", "ws:"))) outsideRequests++
  })
  if (process.env.APP_TOKEN)
    await page.addInitScript((key) => sessionStorage.setItem("access", key), process.env.APP_TOKEN)
  page.setDefaultTimeout(18000)
  page.on("pageerror", () => console.error("Native canvas error"))
  const click = (name) => page.getByRole("button", { name, exact: true }).first().click()
  const stream = page.waitForEvent("websocket", {
    predicate: (ws) => new URL(ws.url()).pathname === "/canvas/ws",
  })
  const received = stream.then((ws) => ws.waitForEvent("framereceived"))
  await page.goto(base + "/?lang=zh-CN")
  const synced = () =>
    page.locator(".native-state").filter({ hasText: "已同步" }).waitFor({ timeout: 30000 })
  await synced()
  const frame = page.frames().find((f) => f.parentFrame())
  // The native editor keeps the active workflow ID in the URL fragment.
  const editor = new URL(frame.url())
  assert.equal(editor.origin + editor.pathname, canvas)
  const graph = () => frame.evaluate(async () => (await window.comfyAPI.app.app.graphToPrompt()).output)
  assert.equal((await graph())[5].inputs.steps, 30)
  await frame.waitForFunction(() => window.comfyAPI.app.app.canvas.low_quality === false)
  await received
  console.log("Native default canvas and event stream passed")
  await page.setViewportSize({ width: 390, height: 844 })
  await click("工作流画布")
  await frame.waitForFunction(() => {
    const { canvas, graph } = window.comfyAPI.app.app
    const xs = graph.nodes.map((n) => n.pos[0])
    return new Set(xs).size === 2 && (Math.min(...xs) + canvas.ds.offset[0]) * canvas.ds.scale > 56
  })
  const beforeFocus = await frame.evaluate(() => window.comfyAPI.app.app.canvas.ds.scale)
  await click("切换侧栏")
  await page.locator(".outline-panel .node-browser button").nth(4).click()
  await page.getByRole("button", { name: "放大选中节点" }).waitFor()
  assert((await frame.evaluate(() => window.comfyAPI.app.app.canvas.ds.scale)) > beforeFocus)
  await click("适应原生画布")
  await frame.waitForFunction(
    (scale) => Math.abs(window.comfyAPI.app.app.canvas.ds.scale - scale) < 0.01,
    beforeFocus,
  )
  await click("返回对话")
  await page.setViewportSize({ width: 1440, height: 950 })
  await synced()
  console.log("Mobile native graph fit passed")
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
  async function control(text) {
    await page.getByLabel("创作描述").fill(text)
    await click("发送")
  }
  await control("定位节点 5")
  await page.getByLabel("选择工作流节点").getByText(/#5/).waitFor()
  await control("/native ZoomIn")
  await page.locator("dialog .command-panel button").filter({ hasText: "Comfy.Canvas.ZoomIn" }).waitFor()
  await click("关闭")
  console.log("Agent focus and native command discovery passed")
  await send("/demo", 1)
  assert.equal(await page.locator(".native .notice").count(), 0)
  await page.getByLabel("创作描述").fill("draft")
  await frame.evaluate(() => {
    const { app } = window.comfyAPI.app
    app.canvas.selectNode(app.graph.getNodeById(1))
  })
  await click("交给 Agent 修改")
  await page.locator(".node-menu button").filter({ hasText: "width" }).click()
  await page.locator("#node-value").fill("320")
  await click("应用到节点")
  await page.locator(".change-summary").getByText("256 → 320").waitFor()
  await synced()
  assert.equal(await page.getByLabel("创作描述").inputValue(), "draft")
  await control("运行工作流")
  await page.locator("dialog").getByText("工作流校验通过").waitFor()
  await click("关闭")
  console.log("Selected node handoff, draft retention, changes and preflight passed")
  assert.equal((await graph())[1].inputs.width, 320)
  await send('/add 3 ImageInvert {"image":["1",0]}', 3)
  await send("/connect 3 0 2 images", 4)
  assert.deepEqual((await graph())[2].inputs.images, ["3", 0])
  console.log("Agent node edits and rewiring passed")
  const submitted = page.waitForResponse((r) => r.url().endsWith("/jobs/native"))
  await frame.evaluate(() => window.comfyAPI.app.app.queuePrompt(0, 1))
  const result = await submitted
  assert(result.ok(), "Native job submission failed")
  const job = await result.json()
  assert.equal(job.session, id)
  await page.locator(".feed .media img").first().waitFor()
  await click("作品库")
  await page.locator("dialog .view-output").first().click()
  await page.getByRole("dialog", { name: "图像查看器" }).locator(".viewer-stage img").waitFor()
  await click("关闭查看器")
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
  await control("保存画布")
  assert.equal((await (await pulled).json()).graph[1].inputs.width, 384)
  await synced()
  console.log("Manual edit protection passed")
  await page.getByLabel("创作描述").fill("draft")
  await click("工作流调参")
  await page.getByLabel("#1 宽度", { exact: true }).fill("448")
  await page.getByLabel("#1 高度", { exact: true }).fill("320")
  await click("在画布定位 #1")
  await click("检查修改")
  await click("校验并保存")
  await page
    .locator(".engine span")
    .filter({ hasText: "v" + (job.revision + 3) })
    .waitFor()
  await synced()
  const tuned = await graph()
  assert.equal(tuned[1].inputs.width, 448)
  assert.equal(tuned[1].inputs.height, 320)
  assert.deepEqual(tuned[2].inputs.images, ["1", 0])
  await page.getByLabel("选择工作流节点").getByText(/#1/).waitFor()
  assert.equal(await page.getByLabel("创作描述").inputValue(), "draft")
  await page.locator(".job-strip .view-output").first().click()
  await page.getByRole("dialog", { name: "图像查看器" }).locator(".viewer-stage img").waitFor()
  await click("关闭查看器")
  console.log("Batch tuning, synced selection and previous output passed")
  assert.equal(outsideRequests, 0, "Unexpected requests outside the studio")
  console.log("Embedded-only canvas and engine passed")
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
