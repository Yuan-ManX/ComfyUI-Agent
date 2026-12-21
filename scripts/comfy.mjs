import assert from "node:assert/strict"
import { chromium } from "playwright-core"
import { existsSync } from "node:fs"
if (existsSync(".env")) process.loadEnvFile(".env")
const base = "http://127.0.0.1:6100"
const headers = { "x-comfy-agent": "1" }
if (process.env.APP_TOKEN) headers.authorization = "Bearer " + process.env.APP_TOKEN
const check = () => fetch(base + "/api/status", { headers }).then((r) => r.json())
let status = await check()
const deadline = Date.now() + 120000
while (["source", "dependencies", "starting"].includes(status.phase) && Date.now() < deadline) {
  await new Promise((done) => setTimeout(done, 1500))
  status = await check()
}
assert(status.online, "Engine unavailable")
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" })
let session
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(12000)
  if (process.env.APP_TOKEN)
    await page.addInitScript((key) => sessionStorage.setItem("access", key), process.env.APP_TOKEN)
  const click = (name) => page.getByRole("button", { name, exact: true }).first().click()
  const errors = []
  page.on("pageerror", () => errors.push("Page error"))
  await page.goto(base, { waitUntil: "networkidle" })
  const created = page.waitForResponse(
    (r) => r.url().endsWith("/sessions") && r.request().method() === "POST",
  )
  await page.getByLabel("创作描述").fill("/demo")
  await click("发送")
  session = await (await created).json()
  await page.locator(".engine span").filter({ hasText: "v1" }).waitFor()
  await click("工作流")
  await click("添加节点")
  await page.getByPlaceholder("输入节点名称").fill("ImageInvert")
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("#types option")).some((o) => o.value === "ImageInvert"),
  )
  await click("插入节点")
  await click("请选择来源节点")
  await page.getByLabel("来源节点").selectOption("1")
  await click("连接")
  await click("关闭参数")
  await page.locator('.react-flow__node[data-id="2"]').click()
  await click("来自 #1 · 输出 0")
  await page.getByLabel("来源节点").selectOption("3")
  await click("连接")
  await click("校验")
  await page.getByText("内置引擎校验 · 通过").waitFor()
  await click("保存版本")
  await click("运行工作流")
  const submitted = page.waitForResponse((r) => r.url().endsWith("/run"))
  await click("确认提交")
  const job = await (await submitted).json()
  assert(job.id, "Job submission failed")
  const preview = page.locator(".media img").first()
  await preview.waitFor({ timeout: 60000 })
  await page.waitForFunction(() => document.querySelector(".media img")?.naturalWidth === 256)
  await click("作品库")
  await page.locator("dialog .media img").first().waitFor()
  await click("关闭")
  const png = await fetch(base + "/api/jobs/" + job.id + "/files/0", { headers })
  assert.equal(png.headers.get("content-type"), "image/png")
  const buffer = Buffer.from(await png.arrayBuffer())
  assert.equal(buffer.readUInt32BE(16), 256)
  const upload = await fetch(base + "/api/images", {
    method: "POST",
    headers: { ...headers, "content-type": "image/png" },
    body: buffer,
  })
  const { image } = await upload.json()
  assert.match(image, /^comfy-agent\//)
  const path = base + "/api/sessions/" + session.id
  async function json(endpoint, method, body) {
    const r = await fetch(path + endpoint, {
      method,
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(body),
    })
    const data = await r.json()
    assert.ok(r.ok, "Workflow request failed")
    return data
  }
  const reloaded = await json("/graph", "PUT", {
    revision: job.revision,
    graph: {
      1: { class_type: "LoadImage", inputs: { image } },
      2: { class_type: "PreviewImage", inputs: { images: ["1", 0] } },
    },
  })
  await json("/run", "POST", { revision: reloaded.revision })
  await page.reload()
  if (!(await page.locator(".history").isVisible()))
    await page.getByRole("button", { name: "切换侧栏" }).click()
  await page.locator(".history button").first().click()
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".feed .media img").length === 2 &&
      [...document.querySelectorAll(".feed .media img")].every((img) => img.naturalWidth === 256),
    null,
    { timeout: 30000 },
  )
  console.log("ComfyUI LoadImage round trip passed")
  if (status.phase === "ready") {
    await click("原生画布")
    page.once("dialog", (dialog) => dialog.accept())
    await page.getByRole("button", { name: "发送到原生画布" }).click({ timeout: 60000 })
    await page.getByText("已发送到原生画布").waitFor()
    const saved = page.waitForResponse(
      (r) => r.url().endsWith("/graph") && r.request().method() === "PUT",
    )
    await click("读取到 Agent")
    const synced = await (await saved).json()
    assert(synced.graph["1"].inputs.image === image, "Image reference changed")
    assert.equal(synced.graph["2"].class_type, "PreviewImage")
    console.log("Native canvas round trip passed")
  }
  assert.deepEqual(errors, [])
  console.log("ComfyUI live test passed")
} finally {
  if (session?.id) await fetch(base + "/api/sessions/" + session.id, { method: "DELETE", headers })
  await browser.close()
}
