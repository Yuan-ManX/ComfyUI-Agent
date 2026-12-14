import { chromium } from "playwright-core"
import assert from "node:assert/strict"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
const dir = await mkdtemp(join(tmpdir(), "comfy-ui-"))
console.log(dir)
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
})
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(6500)
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (e) => {
    if (e.type() === "error") errors.push(e.text())
  })
  const shot = async (name) =>
    page.screenshot({ path: join(dir, name + ".png"), animations: "disabled" })
  const click = async (name) => page.getByRole("button", { name, exact: true }).first().click()
  const view = async (width, height) => {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(350)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await page.goto("http://127.0.0.1:4000/", { waitUntil: "networkidle" })
  const icons = await page
    .locator('link[rel="icon"],link[rel="apple-touch-icon"]')
    .evaluateAll((links) => links.map((link) => link.href))
  assert.equal(icons.length, 3)
  for (const url of icons) {
    const response = await page.request.get(url)
    assert(response.ok(), url)
    assert(response.headers()["content-type"].startsWith("image/"))
  }
  assert(
    await page
      .locator(".brand img")
      .first()
      .evaluate((img) => img.complete && img.naturalWidth > 0),
  )
  await shot("home")
  await view(390, 844)
  if (await page.locator(".shade").isVisible())
    await page.locator(".shade").click({ position: { x: 365, y: 200 } })
  await shot("mobile")
  await click("工作流画布")
  await page.locator(".react-flow__node").first().waitFor()
  await shot("smallgraph")
  assert(
    await page
      .locator(".canvas-bar")
      .first()
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  )
  await click("返回对话")
  await click("只读诊断")
  assert.equal(await page.locator(".mode").textContent(), "诊断")
  await click("只读诊断")
  await view(320, 690)
  assert(await page.locator(".tools").evaluate((el) => el.scrollWidth <= el.clientWidth))
  await view(1024, 768)
  await view(1440, 900)
  if (!(await page.locator("aside").isVisible())) await click("切换侧栏")
  await click("收起侧栏")
  await click("查看全部")
  await click("收藏霓虹回声")
  await click("收藏")
  assert.equal(await page.locator(".idea").count(), 1)
  await click("收藏霓虹回声")
  assert.equal(await page.locator(".idea").count(), 0)
  await click("推荐")
  await page.locator("dialog").getByText("查看全部").click()
  await page.locator("dialog").getByText("霓虹回声").click()
  assert((await page.getByLabel("创作描述").inputValue()).includes("银发"))
  await click("查看全部")
  await click("换一组")
  await click("电影感人像")
  const input = page.getByLabel("创作描述")
  assert((await input.inputValue()).includes("橙色冲锋衣"))
  if (process.argv.includes("--preview")) process.exitCode = errors.length ? 1 : 0
  else {
    const initial = await page.request.get("http://127.0.0.1:4000/api/status")
    assert.equal((await initial.json()).model, null, "Use an isolated local-mode server for UI tests")
    const created = page.waitForResponse(
      (r) => r.url().endsWith("/sessions") && r.request().method() === "POST",
    )
    await click("发送")
    const session = await (await created).json()
    try {
      await page.getByText("工作流 v1", { exact: false }).first().waitFor()
      await shot("chat")
      await input.fill("改成 768×1024，30 步")
      await click("检查工作流")
      await page.getByText("当前工作流包含", { exact: false }).first().waitFor()
      assert.equal(await input.inputValue(), "改成 768×1024，30 步")
      const exporting = page.waitForEvent("download")
      await click("导出")
      assert((await exporting).suggestedFilename().endsWith(".json"))
      await input.press("Enter")
      await page.getByText("工作流 v2", { exact: false }).first().waitFor()
      await page.locator('.react-flow__node[data-id="5"]').click()
      await click("交给 Agent 修改")
      assert.equal(await input.inputValue(), "/set 5 steps 30")
      await click("关闭参数")
      await click("工作流画布")
      await page.locator(".react-flow__node").first().waitFor()
      await page.waitForTimeout(300)
      await shot("graph")
      const visible = await page.locator(".react-flow__node").evaluateAll((elements) =>
        elements.map((node) => {
          const bounds = node.getBoundingClientRect(),
            area = node.closest(".react-flow").getBoundingClientRect()
          return (
            bounds.top >= area.top &&
            bounds.bottom <= area.bottom &&
            bounds.left >= area.left &&
            bounds.right <= area.right
          )
        }),
      )
      assert(
        visible.length === 7 && visible.every(Boolean),
        "Expected all seven nodes within the viewport",
      )
      const node = page.locator('.react-flow__node[data-id="1"]')
      const box = await node.boundingBox()
      await page.mouse.move(box.x + 20, box.y + 15)
      await page.mouse.down()
      await page.mouse.move(box.x + 65, box.y + 30, { steps: 12 })
      await page.mouse.up()
      assert((await node.boundingBox()).x > box.x + 24)
      const stored = () =>
        page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), "layout:" + session.id)
      const dragged = (await stored())["1"]
      await click("JSON")
      await click("画布")
      await page.waitForTimeout(320)
      await node.waitFor()
      const restoredX = await node.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)
      assert(
        Math.abs(restoredX - dragged.x) < 0.1 && restoredX > 20,
        JSON.stringify({ restoredX, dragged }),
      )
      await page.getByLabel("定位节点").selectOption("5")
      await page.waitForTimeout(320)
      assert.equal(await page.locator(".react-flow__node.selected").getAttribute("data-id"), "5")
      await click("整理布局")
      assert.equal(await stored(), null)
      await page.waitForTimeout(200)
      assert(Math.abs((await node.boundingBox()).x - box.x) < 3)
      await click("JSON")
      const raw = page.getByLabel("工作流 JSON")
      const g = JSON.parse(await raw.inputValue())
      assert.equal(g[5].inputs.steps, 30)
      assert.equal(g[4].inputs.width, 768)
      await click("版本")
      await page.locator(".versions button").last().click()
      await click("保存版本")
      await page.locator(".engine span").filter({ hasText: "v3" }).waitFor()
      await click("运行工作流")
      await page.getByText("确认提交").waitFor()
      await click("关闭")
      await click("添加节点")
      await page.getByPlaceholder("输入节点名称").fill("ImageInvert")
      await click("插入节点")
      await page.locator('.react-flow__node[data-id="8"]').waitFor()
      await click("撤销")
      assert.equal(await page.locator(".react-flow__node").count(), 7)
      await click("重做")
      assert.equal(await page.locator(".react-flow__node").count(), 8)
      await click("放弃修改")
      await click("返回对话")
      const status = await (await page.request.get("http://127.0.0.1:4000/api/status")).json()
      const origin = new URL(status.comfyUI || status.comfy).origin
      await page.route(origin + "/**", (route) => {
        const path = new URL(route.request().url()).pathname
        if (path === "/extensions/agent_bridge/bridge.js")
          return route.fulfill({
            path: "comfyui/agent_bridge/js/bridge.js",
            contentType: "application/javascript",
          })
        if (path === "/scripts/app.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: `
          let graph
          export const app={registerExtension(ext){ext.setup()},async loadApiJson(g){graph=g},async graphToPrompt(){graph["5"].inputs.steps=42;return {output:graph}}}
        `,
          })
        return route.fulfill({
          contentType: "text/html",
          body: '<script type="module" src="/extensions/agent_bridge/bridge.js"></script>',
        })
      })
      await click("原生 ComfyUI")
      page.once("dialog", (d) => d.accept())
      await click("发送到原生画布")
      await page.getByText("已发送到原生画布").waitFor()
      await click("读取到 Agent")
      await page.locator(".engine span").filter({ hasText: "v4" }).waitFor()
      await click("工作流")
      await click("JSON")
      assert.equal(JSON.parse(await raw.inputValue())[5].inputs.steps, 42)
      await input.fill("/set 5 steps 37")
      await click("发送")
      await page.locator(".engine span").filter({ hasText: "v5" }).waitFor()
      await click("JSON")
      const edited = JSON.parse(await raw.inputValue())
      assert.equal(edited[5].inputs.steps, 37)
      edited[5]._meta = { title: {} }
      await raw.fill(JSON.stringify(edited))
      await click("画布")
      await page.getByText("请检查 JSON 结构", { exact: false }).waitFor()
      await input.fill("/remove 7")
      await click("发送")
      await page.getByText("请先保存或放弃画布修改").waitFor()
      await click("放弃修改")
      await click("新建对话")
      await click("工作流库")
      await page.locator(".versions button").first().click()
      await page.locator(".react-flow__node").first().waitFor()
      await click("新建对话")
    } finally {
      if (session.id)
        await page.request.delete("http://127.0.0.1:4000/api/sessions/" + session.id, {
          headers: { "x-comfy-agent": "1" },
        })
    }
  }
  await page.goto("http://127.0.0.1:4000/#idea=orbit&ratio=3%3A4&steps=40")
  await page.reload({ waitUntil: "networkidle" })
  assert((await input.inputValue()).includes("宇航员"))
  assert.equal(await page.locator(".choice:not(.mode)").textContent(), "3:4")
  await click("生成参数")
  assert.equal(await page.locator('[name="seed"]').inputValue(), "26719")
  assert.equal(await page.locator('[name="steps"]').inputValue(), "40")
  await click("关闭")
  // Both the inspector and graph use the same ComfyUI definitions.
  const requests = new Map()
  await page.route("**/api/status", (route) =>
    route.fulfill({
      json: { online: true, model: null, device: "test", comfy: "http://127.0.0.1:8188" },
    }),
  )
  await page.route("**/api/models", (route) => route.fulfill({ json: [] }))
  await page.route("**/api/nodes?name=*", (route) => {
    const type = new URL(route.request().url()).searchParams.get("name")
    requests.set(type, (requests.get(type) || 0) + 1)
    return route.fulfill({ json: { input: { required: { sampler_name: [["test-sampler"]] } } } })
  })
  await page.reload({ waitUntil: "networkidle" })
  await page.locator('.react-flow__node[data-id="5"]').click()
  await page
    .locator("datalist option")
    .filter({ hasText: "test-sampler" })
    .first()
    .waitFor({ state: "attached" })
  await click("来自 #1 · 输出 0")
  await page.getByLabel("来源节点").waitFor()
  assert.equal(requests.size, 6)
  assert([...requests.values()].every((n) => n === 1))
  assert.deepEqual(errors, [])
  console.log("UI passed")
} finally {
  await browser.close()
}
