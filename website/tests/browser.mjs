import { chromium } from "playwright-core"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { locales } from "../public/scripts/locales.js"
import { featured } from "../public/scripts/works.js"
const dir = await mkdtemp(join(tmpdir(), "comfy-site-"))
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on("download", () => errors.push("Unexpected download"))
  page.on("pageerror", () => errors.push("Page error"))
  page.on("console", (e) => {
    if (e.type() === "error") errors.push("Console error")
  })
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push("HTTP " + r.status())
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
  const pages = process.argv.includes("--pages")
  const base = pages ? "https://yuan-manx.github.io/ComfyUI-Agent/" : "http://127.0.0.1:5000/"
  if (pages) {
    // Only the static publication directory exists in this simulated Pages origin.
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url())
      if (!url.href.startsWith(base)) {
        errors.push("Unexpected network request")
        return route.abort()
      }
      const file = url.pathname.slice(new URL(base).pathname.length) || "index.html"
      const path = new URL("../public/" + file, import.meta.url)
      try {
        await route.fulfill({ path: fileURLToPath(path) })
      } catch {
        await route.fulfill({ status: 404, body: "Not found" })
      }
    })
  }
  await page.addInitScript(() => localStorage.setItem("site-lang", "zh-CN"))
  await page.goto(base, { waitUntil: "networkidle" })
  assert.equal(
    await page.locator(".launch").getAttribute("href"),
    "https://github.com/Yuan-ManX/ComfyUI-Agent",
  )
  assert.equal(await page.locator('a[href*="localhost"],a[href*="127.0.0.1"]').count(), 0)
  assert.equal(await page.locator(".launch").getAttribute("target"), "_blank")
  assert.match(await page.locator(".launch").innerText(), /GitHub/)
  assert.equal(await page.locator("footer .footer-links").count(), 3)
  assert.equal(await page.locator("#footer-cases a").count(), 4)
  const github = page.locator(".finale a")
  assert.equal(await github.getAttribute("href"), "https://github.com/Yuan-ManX/ComfyUI-Agent")
  assert.equal(await github.getAttribute("target"), "_blank")
  assert.match(await github.innerText(), /GitHub/)
  assert.equal(await page.locator(".meter button").count(), 8)
  const icons = await page
    .locator('link[rel="icon"],link[rel="apple-touch-icon"]')
    .evaluateAll((links) => links.map((link) => link.href))
  assert.equal(icons.length, 3)
  for (const url of icons) {
    assert(
      await page.evaluate(async (src) => {
        const response = await fetch(src)
        return response.ok && response.headers.get("content-type")?.startsWith("image/")
      }, url),
      url,
    )
  }
  assert(
    await page
      .locator(".brand img")
      .first()
      .evaluate((img) => img.complete && img.naturalWidth > 0),
  )
  assert.equal(await page.locator("html").getAttribute("lang"), "en")
  assert.equal(await page.title(), "ComfyUI-Agent：Open-source AI agent for ComfyUI")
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
  await hit("#toggle")
  assert.equal(await page.locator("#changing").textContent(), "epic landscapes")
  await hit("#previous")
  assert.equal(await page.locator("#changing").textContent(), "cinematic portraits")
  await hit("#next")
  await hit(".menu")
  await hit(".fly>button")
  assert(await page.locator("#nav-features").isVisible())
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  assert.equal(await page.locator(".menu").getAttribute("aria-expanded"), "false")
  await hit("#create")
  await page.waitForSelector('.presets button:nth-child(2)[aria-pressed="true"]')
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
  await hit('.frame[data-position="center"]')
  const state = () =>
    page.evaluate(() => ({
      prompt: document.querySelector("#request").textContent,
      size: document.querySelector("#dimensions").textContent,
      steps: Number(document.querySelector("#sampling").value),
    }))
  assert.deepEqual(await state(), { prompt: locales.en.captions[1], size: "1280 × 720", steps: 30 })
  await view(1440, 900)
  await page.locator(".presets button").nth(2).click()
  await page.locator("#sampling").press("ArrowRight")
  assert.equal((await state()).steps, 40)
  assert.equal((await state()).prompt, locales.en.captions[2])
  await hit("#plus")
  assert.equal(await page.locator("#fit").textContent(), "125%")
  await hit("#fit")
  const prompt = "夜空中的灯塔 <b>blue</b>\n" + "A quiet sea. ".repeat(40).trim()
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
  await page.fill("#scene", prompt)
  await hit("#options")
  await page.selectOption("#format", "3:4")
  await page.selectOption("#quality", "20")
  await hit("#create")
  const custom = await state()
  assert.deepEqual(custom, { prompt, size: "864 × 1152", steps: 20 })
  assert(page.url() === base, "Unexpected page navigation")
  await hit("#portrait")
  await hit("#check")
  assert.match(await page.locator("#response").textContent(), /nine links/)
  await shot("custom")
  await hit(".presets button")
  await page.locator(".presets button").last().click()
  assert.deepEqual(await state(), { ...custom, size: "720 × 1280" })
  await hit("#restore")
  assert.deepEqual(await state(), custom)
  await hit("#edit")
  assert.equal(await page.inputValue("#scene"), prompt)
  await page.locator("#scene").press("Enter")
  assert.deepEqual(await state(), custom)
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }))
  await hit("#options")
  await hit(".examples button")
  assert.equal(await page.locator(".examples button").first().getAttribute("aria-pressed"), "true")
  assert.equal(await page.inputValue("#scene"), locales.en.captions[0])
  await hit("#create")
  assert.equal((await state()).prompt, locales.en.captions[0])
  await page.locator("#tools").evaluate((el) => el.scrollIntoView({ behavior: "instant" }))
  await shot("studio")
  await hit(".aspect-photo")
  assert.equal((await state()).size, "720 × 1280")
  await hit("#sample")
  assert.equal((await state()).prompt, locales.en.captions[0])
  await view(520, 757)
  await page.emulateMedia({ reducedMotion: "reduce" })
  for (let i = 0; i < featured.length; i++) {
    await page.locator(".meter button").nth(i).click()
    assert.equal(await page.locator(".frame:visible").count(), 3)
    await hit("#sample")
    assert.equal((await state()).prompt, locales.en.captions[featured[i]])
  }
  await hit("#next")
  assert.equal(await page.locator(".hero").getAttribute("data-slide"), "0")
  await hit("#previous")
  assert.equal(await page.locator(".hero").getAttribute("data-slide"), "7")
  await page.locator("#features").evaluate((el) => el.scrollIntoView())
  await shot("split")
  const agent = await page.locator(".conversation").boundingBox()
  const canvas = await page.locator("#graph").boundingBox()
  assert(agent.x + agent.width <= canvas.x && canvas.y >= agent.y && canvas.y < agent.y + agent.height)
  await page.fill("#rewrite", "A red train at night")
  await hit("#revise button")
  assert.equal((await state()).prompt, "A red train at night")
  await hit("#restore")
  assert.equal((await state()).prompt, locales.en.captions[featured.at(-1)])
  await hit("#expand")
  assert(await page.locator(".conversation").isHidden())
  assert((await page.locator("#graph").boundingBox()).width > canvas.width)
  await hit("#expand")
  assert(await page.locator(".conversation").isVisible())
  await view(1440, 900)
  await hit("#more")
  assert.equal(await page.locator(".gallery-card").count(), 12)
  assert.equal(await page.locator(".grid a, .grid button, dialog").count(), 0)
  const beforeGallery = await state()
  const galleryUrl = page.url()
  for (const [index, title] of locales.en.titles.entries()) {
    const card = page.locator(".gallery-card").nth(index)
    assert((await card.textContent()).includes(title))
    await card.click()
    assert(page.url() === galleryUrl, "Unexpected gallery navigation")
    assert.deepEqual(await state(), beforeGallery)
  }
  await page.locator(".filters button").last().click()
  assert.equal(await page.locator(".gallery-card").count(), 2)
  await shot("gallery")
  await hit('[aria-controls="nav-useCases"]')
  await hit("#cases a")
  assert.equal(await page.locator(".gallery-card").count(), 3)
  await hit("summary")
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" }))
  await shot("finale")
  await hit("#footer-cases a")
  assert.equal(await page.locator(".gallery-card").count(), 3)
  await page.emulateMedia({ reducedMotion: "reduce" })
  for (const lang of ["zh-CN", "ja", "ko", "es", "en"]) {
    await page.selectOption("#locale", lang)
    await page.waitForSelector("html[lang='" + lang + "']")
    await page.waitForLoadState("load")
    assert.equal(await page.title(), "ComfyUI-Agent：" + locales[lang].eyebrow)
    assert.equal(await page.evaluate(() => localStorage.getItem("comfyui-agent:language")), lang)
    assert.equal(
      await page
        .locator('a[download], [href*=".json"], #source, #draft-source, #download, #export')
        .count(),
      0,
    )
    assert.equal(await page.locator(".finale p").textContent(), locales[lang].fullIntro)
    assert.equal(
      await page.locator(".launch").getAttribute("href"),
      "https://github.com/Yuan-ManX/ComfyUI-Agent",
    )
    await page.evaluate(() => scrollTo(0, 0))
    await fit()
    await view(320, 690)
    await fit()
    await hit("#options")
    assert(await page.locator(".builder-tools").evaluate((el) => el.scrollWidth <= el.clientWidth), lang)
    await hit("#options")
    await view(390, 844)
    if (lang === "ja") await shot("ja")
    await fit()
    if (lang === "en") {
      await page.locator("#features").evaluate((el) => el.scrollIntoView())
      assert(
        await page
          .locator("#graph")
          .evaluate((el) => el.clientWidth <= el.closest(".player").clientWidth),
      )
      await shot("mobile-graph")
    }
    await view(980, 800)
    await fit()
    await view(1440, 900)
    if (lang === "zh-CN") await shot("zh")
    await fit()
    assert.equal(await page.locator("details").count(), 6)
  }
  assert.deepEqual(errors, [])
  if (pages) {
    await page.goto(base + "404.html")
    assert.equal(await page.locator("a").evaluate((a) => a.href), base)
    await hit("a")
    await page.waitForSelector(".presets button")
    assert.deepEqual(errors, [])
  }
  console.log("Website passed", base)
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true })
}
