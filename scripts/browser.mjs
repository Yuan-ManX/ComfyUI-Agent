import { chromium } from "playwright-core"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
const dir = await mkdtemp(join(tmpdir(), "comfy-ui-"))
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
})
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.addInitScript(() => sessionStorage.setItem("studio.canvas", "light"))
  page.setDefaultTimeout(6500)
  page.on("pageerror", () => errors.push("page error"))
  page.on("console", (e) => {
    if (e.type() === "error") errors.push("console error")
  })
  const shot = async (name) =>
    page.screenshot({ path: join(dir, name + ".png"), animations: "disabled" })
  const click = async (name) => page.getByRole("button", { name, exact: true }).first().click()
  const view = async (width, height) => {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(350)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  // Keep the screenshots free of conversation titles from the local workspace.
  await page.route("**/api/sessions", (route) => route.fulfill({ json: [] }), { times: 1 })
  await page.goto("http://127.0.0.1:6100/", { waitUntil: "networkidle" })
  const locale = page.locator("header.top select")
  assert.equal(await locale.inputValue(), "en")
  for (const lang of ["ja", "ko", "es", "zh-CN"]) {
    await locale.selectOption(lang)
    assert.equal(await page.locator("html").getAttribute("lang"), lang)
  }
  assert.equal(await page.title(), "ComfyUI-Agent： 创作工作台")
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
  const sidebar = page.locator("aside")
  const checkDocked = async () => {
    assert(await sidebar.isVisible())
    assert(await page.locator(".rail").isHidden())
    assert(await page.locator(".wordmark").isHidden())
    assert(await page.locator(".shade").isHidden())
    const side = await sidebar.boundingBox()
    assert(side.x + side.width <= (await page.locator("main").boundingBox()).x)
    assert(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth))
  }
  await checkDocked()
  assert.equal(await page.locator(".history button").count(), 0)
  assert.equal(await page.locator(".choice:not(.mode)").textContent(), "16:9")
  await shot("home")
  await page.getByLabel("创作描述").fill("draft")
  await click("工作流调参")
  const tuneSteps = page.getByLabel("#5 采样步数", { exact: true })
  const reviewChanges = page.getByRole("button", { name: "检查修改", exact: true })
  await tuneSteps.fill("151")
  assert(await reviewChanges.isDisabled())
  await tuneSteps.fill("36")
  await click("交换 #4 宽高")
  await click("撤销调参")
  assert.equal(await page.getByLabel("#4 宽度", { exact: true }).inputValue(), "1280")
  await click("重做调参")
  await page.getByLabel("筛选可调参数").fill("width")
  assert(await tuneSteps.isHidden())
  await reviewChanges.click()
  assert.equal(await page.locator(".tuning-review del").count(), 3)
  await click("撤回 #4 width")
  await page.keyboard.press("Escape")
  assert(await page.locator(".tuning").isVisible())
  page.once("dialog", (dialog) => dialog.accept())
  await click("关闭调参")
  assert.equal(await page.getByLabel("创作描述").inputValue(), "draft")
  await page.getByLabel("创作描述").fill("")
  console.log("Tuning validation, undo, filter and discard passed")
  await click("放大示例")
  const viewer = page.getByRole("dialog", { name: "图像查看器" })
  await click("对比")
  const boundary = viewer.getByRole("slider")
  await boundary.press("ArrowRight")
  assert.equal(await boundary.getAttribute("aria-valuenow"), "52")
  await click("交换左右图片")
  assert.match(await viewer.locator(".viewer-tag.a").innerText(), /霓虹回声/)
  await click("放大图片")
  assert.equal(await viewer.locator(".viewer-scale").innerText(), "125%")
  await click("适应窗口")
  await click("关闭查看器")
  assert.equal(await page.locator(".sample-card h2").textContent(), "越过晨昏线")
  await click("调整示例宽度")
  await page.locator(".size-presets").getByText("3:4").click()
  await click("交换宽高")
  assert.equal(await page.locator(".size-edit [name=width]").inputValue(), "1152")
  assert.equal(await page.locator(".size-edit [name=height]").inputValue(), "864")
  await page.keyboard.press("Escape")
  await click("取消节点选择")
  await click("专注画布")
  assert(await sidebar.isHidden())
  assert(await page.locator(".studio").isHidden())
  await page.keyboard.press("Escape")
  await checkDocked()
  await page.locator(".outline-panel .node-browser button").nth(4).click()
  await page.locator('.react-flow__node.selected[data-id="5"]').waitFor()
  await click("连线")
  await click("定位节点 #2 positive")
  await page.locator('.react-flow__node.selected[data-id="2"]').waitFor()
  await click("定位节点 #5 positive")
  await page.locator('.react-flow__node.selected[data-id="5"]').waitFor()
  await click("居中显示所有节点")
  await click("取消节点选择")
  const prompt = page.getByLabel("创作描述")
  await prompt.fill("/che")
  await prompt.press("Tab")
  assert.equal(await prompt.inputValue(), "/check")
  await prompt.fill("")
  assert.equal(await page.locator(".thumbnails button").count(), 12)
  await page.locator(".sample-card").press("ArrowRight")
  assert.equal(await page.locator(".sample-card h2").textContent(), "霓虹回声")
  await click("上一张示例")
  await click("新建对话")
  await click("搜索对话")
  await click("关闭")
  await checkDocked()
  const studio = page.locator(".studio")
  const studioWidth = async () => (await studio.boundingBox()).width
  const before = await studioWidth()
  const splitter = page.getByRole("separator", { name: "调整 Agent 宽度" })
  await splitter.press("ArrowRight")
  assert.equal(await studioWidth(), before + 24)
  await splitter.dblclick()
  assert.equal(await studioWidth(), before)
  await click("小地图")
  assert.equal(await page.locator(".react-flow__minimap").count(), 0)
  await click("小地图")
  await click("放大")
  await page.waitForTimeout(240)
  await click("适应画布")
  await click("落日行星")
  await page.locator(".sample-card h2").filter({ hasText: "落日行星" }).waitFor()
  await click("JSON")
  const selected = JSON.parse(await page.getByLabel("工作流 JSON").inputValue())
  assert.equal(selected[5].inputs.seed, 59128)
  assert.equal(selected[2].inputs.text, await page.getByLabel("创作描述").inputValue())
  await click("画布")
  await click("新建对话")
  await page.locator(".react-flow__node").first().waitFor()
  await checkDocked()
  await view(390, 844)
  await shot("mobile")
  await click("切换侧栏")
  assert(await page.locator(".shade").isVisible())
  await page.keyboard.press("Escape")
  assert(await sidebar.isHidden())
  await click("工作流画布")
  await page.locator(".react-flow__node").first().waitFor()
  await shot("smallgraph")
  const bounds = await page.locator(".react-flow__nodes").evaluate((el) => {
    const nodes = [...el.children].map((n) => n.getBoundingClientRect())
    return {
      w: Math.max(...nodes.map((n) => n.right)) - Math.min(...nodes.map((n) => n.left)),
      h: Math.max(...nodes.map((n) => n.bottom)) - Math.min(...nodes.map((n) => n.top)),
    }
  })
  assert(bounds.h > bounds.w, "Expected a portrait node layout")
  assert(
    await page
      .locator(".canvas-bar")
      .first()
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  )
  await click("返回对话")
  for (const [name, accept] of [
    ["上传图片", "image/png,image/webp,image/jpeg"],
    ["导入工作流", ".json"],
  ]) {
    const fileChooser = page.waitForEvent("filechooser")
    await page.locator(".compose").getByRole("button", { name, exact: true }).click()
    assert.equal(await (await fileChooser).element().getAttribute("accept"), accept)
  }
  const mode = page.locator(".compose").getByRole("button", { name: "只读诊断", exact: true })
  await mode.click()
  assert.equal(await mode.getAttribute("aria-pressed"), "true")
  assert(await page.locator(".tools .choice").isHidden())
  await mode.click()
  assert.equal(await mode.getAttribute("aria-pressed"), "false")
  await click("工作台设置")
  await click("关闭")
  await view(320, 690)
  assert(await page.locator(".tools").evaluate((el) => el.scrollWidth <= el.clientWidth))
  for (const width of [520, 801, 960, 1024, 1280, 1440]) {
    await view(width, width === 1440 ? 900 : 768)
    await checkDocked()
    if (width > 800) {
      for (const key of [".canvas-bar", ".graph-nav"]) {
        assert(
          await page
            .locator(key)
            .first()
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
          key + " " + width,
        )
      }
    }
    assert(
      await page.locator(".tools").evaluate((el) => el.scrollWidth <= el.clientWidth),
      String(width),
    )
    assert(await page.locator(".top").evaluate((el) => el.scrollWidth <= el.clientWidth), String(width))
  }
  await click("收起侧栏")
  assert(await page.locator(".rail").isVisible())
  await click("切换侧栏")
  await checkDocked()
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
  await page.locator("dialog").getByText("电影感人像").click()
  const input = page.getByLabel("创作描述")
  assert((await input.inputValue()).includes("橙色冲锋衣"))
  assert.equal(await page.locator(".sample-card h2").textContent(), "电影感人像")
  await page.locator(".cover-preview svg.idea-image").waitFor()
  await shot("tile")
  if (process.argv.includes("--preview")) process.exitCode = errors.length ? 1 : 0
  else {
    const initial = await page.request.get("http://127.0.0.1:6100/api/status")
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
      await input.fill("@")
      await page.getByLabel("搜索工作流节点").fill("sampler")
      assert.equal(await page.locator(".node-menu .node-browser button").count(), 1)
      await page.locator(".node-menu button").filter({ hasText: "KSampler" }).first().click()
      await page.locator(".node-menu button").filter({ hasText: "steps" }).click()
      assert.equal(await page.locator("#node-value").inputValue(), "30")
      await page.getByLabel("滑动调整数值").fill("45")
      assert.equal(await page.locator("#node-value").inputValue(), "45")
      await click("还原")
      assert.equal(await page.locator("#node-value").inputValue(), "30")
      await page.keyboard.press("Escape")
      await input.fill("draft")
      await page.locator('.react-flow__node[data-id="5"]').click()
      await click("交给 Agent 修改")
      await page.locator(".node-menu button").filter({ hasText: "steps" }).click()
      assert.equal(await page.locator("#node-value").inputValue(), "30")
      assert.equal(await input.inputValue(), "draft")
      await page.keyboard.press("Escape")
      await input.fill("")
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
      const origin = "http://127.0.0.1:7100"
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
      await click("原生画布")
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
        await page.request.delete("http://127.0.0.1:6100/api/sessions/" + session.id, {
          headers: { "x-comfy-agent": "1" },
        })
    }
  }
  await page.goto("http://127.0.0.1:6100/?lang=zh-CN#idea=orbit&ratio=3%3A4&steps=40")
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
      json: {
        phase: "ready",
        resources: true,
        online: true,
        model: null,
        version: "test",
      },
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
  await click("新建对话")
  const fixture = { id: "fixture", revision: 0, graph: {}, messages: [], title: "Test", updated: 0 }
  await page.route("**/api/sessions", (route) =>
    route.fulfill({ json: route.request().method() === "POST" ? fixture : [] }),
  )
  await page.route("**/api/sessions/fixture/graph", (route) => {
    const { graph, revision } = route.request().postDataJSON()
    return route.fulfill({ json: { ...fixture, graph, revision: revision + 1 } })
  })
  await page.route("**/api/sessions/fixture/versions/1", (route) => route.fulfill({ json: selected }))
  await page.route("**/api/sessions/fixture/versions", (route) => route.fulfill({ json: [] }))
  await page.route("**/api/models", (route) => route.fulfill({ json: ["fixture.safetensors"] }))
  await page.route("**/api/validate", (route) => {
    const graph = route.request().postDataJSON()
    const issues = graph[1].inputs.ckpt_name === "fixture.safetensors" ? [] : ["missing"]
    return route.fulfill({ json: { online: true, issues } })
  })
  await click("运行工作流")
  await page.locator("dialog select").selectOption("fixture.safetensors")
  const submit = page.getByRole("button", { name: "确认提交" })
  assert(await submit.isDisabled())
  await click("保存并重新校验")
  await page.getByText("工作流校验通过").waitFor()
  assert(await submit.isEnabled())
  await click("关闭")
  console.log("Checkpoint selection and preflight passed")
  assert.deepEqual(errors, [])
  console.log("UI passed")
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true })
}
