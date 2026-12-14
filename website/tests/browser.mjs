import { chromium } from "playwright-core"
import assert from "node:assert/strict"
import { mkdtemp, readFile } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { works } from "../public/scripts/works.js"
const dir = await mkdtemp(join(tmpdir(), "comfy-site-"))
console.log(dir)
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on("pageerror", (e) => (console.log(e.stack), errors.push(e.message)))
  page.on("console", (e) => {
    if (e.type() === "error") (console.log(e.text()), errors.push(e.text()))
  })
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  const shot = async (name) =>
    page.screenshot({ path: join(dir, name + ".png"), animations: "disabled" })
  const view = async (width, height) => {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(200)
  }
  const fit = async () =>
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth === innerWidth),
      "horizontal overflow",
    )
  const hit = (selector) => page.locator(selector).first().click()
  await page.goto("http://127.0.0.1:5000/", { waitUntil: "networkidle" })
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
  assert.equal(await page.locator("html").getAttribute("lang"), "en")
  await shot("hero")
  await page.locator("#features").evaluate((e) => e.scrollIntoView({ behavior: "instant" }))
  await page.waitForTimeout(220)
  await shot("graph")
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
  await view(390, 844)
  await shot("mobile")
  await fit()
  assert.deepEqual(errors, [])
  await page.waitForSelector('.hero[data-slide="1"]', { timeout: 8500 })
  assert.match(await page.locator("#create").getAttribute("href"), /idea=dusk/)
  await hit("#toggle")
  await hit("#caption")
  await page.selectOption("#ratio", "3:4")
  await page.selectOption("#steps", "40")
  assert.match(await page.locator("#remix").getAttribute("href"), /idea=dusk&ratio=3%3A4&steps=40/)
  async function getGraph(sel) {
    const evt = page.waitForEvent("download")
    await hit(sel)
    return JSON.parse(await readFile(await (await evt).path(), "utf8"))
  }
  const draft = await getGraph("#download")
  assert.equal(draft[4].inputs.width, 864)
  assert.equal(draft[5].inputs.steps, 40)
  await hit(".close")
  await view(1440, 900)
  await page.locator(".presets button").last().click()
  await page.locator("#sampling").press("ArrowRight")
  const graph = await getGraph("#export")
  assert.equal(graph[5].inputs.steps, 40)
  assert.equal(graph[5].inputs.seed, works[2].seed)
  await hit("#plus")
  assert.equal(await page.locator("#fit").textContent(), "125%")
  await hit("#fit")
  await hit("#more")
  assert.equal(await page.locator(".gallery-card").count(), 12)
  await page.locator(".filters button").last().click()
  assert.equal(await page.locator(".gallery-card").count(), 2)
  await hit(".gallery-card")
  await shot("detail")
  await hit(".close")
  await hit("summary")
  await page.emulateMedia({ reducedMotion: "reduce" })
  for (const lang of ["zh-CN", "ja", "ko", "es", "en"]) {
    await page.selectOption("#locale", lang)
    await page.waitForSelector("html[lang='" + lang + "']")
    await page.waitForLoadState("load")
    await page.evaluate(() => scrollTo(0, 0))
    await fit()
    await view(320, 690)
    await fit()
    await view(390, 844)
    if (lang === "ja") await shot("ja")
    await fit()
    await view(1440, 900)
    if (lang === "zh-CN") await shot("zh")
    await fit()
    assert.equal(await page.locator("details").count(), 5)
  }
  assert.deepEqual(errors, [])
  console.log("Website passed")
} finally {
  await browser.close()
}
