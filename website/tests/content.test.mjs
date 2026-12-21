import { test } from "node:test"
import { readFile, stat } from "node:fs/promises"
import assert from "node:assert/strict"
import { locales } from "../public/scripts/locales.js"
import { works, sizes, featured, artworkUrl } from "../public/scripts/works.js"

const source = new URL("../public/", import.meta.url)
const html = await readFile(new URL("index.html", source), "utf8")
test("local assets and section targets resolve", async () => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  assert.equal(ids.length, new Set(ids).size)
  for (const [, link] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (link.startsWith("#")) assert(ids.includes(link.slice(1)), link)
    if (link.startsWith(".")) assert((await stat(new URL(link, source))).isFile(), link)
  }
  for (const work of works) {
    const file = artworkUrl(work)
    assert((await stat(new URL(file, source))).size > 1000)
  }
})
test("all six preview sizes match their aspect ratios", () => {
  assert.equal(Object.keys(sizes).length, 6)
  for (const [ratio, [width, height]] of Object.entries(sizes)) {
    const [x, y] = ratio.split(":").map(Number)
    assert.equal(width * y, height * x)
    assert.equal(width % 8, 0)
    assert.equal(height % 8, 0)
  }
})
test("all locales cover navigation, artwork, controls and FAQ", () => {
  const keys = [...html.matchAll(/data-t="([^"]+)"/g)].map((m) => m[1])
  assert.equal(Object.keys(locales).length, 5)
  for (const t of Object.values(locales)) {
    assert.deepEqual(Object.keys(t).sort(), Object.keys(locales.en).sort())
    for (const key of keys) assert(t[key], key)
    assert.equal(t.titles.length, works.length)
    assert.equal(t.captions.length, works.length)
    assert(t.captions.every((label) => label.trim()))
    for (const list of [t.headlines, t.tabs]) {
      assert.equal(list.length, featured.length)
      assert(list.every((label) => label.trim()))
    }
    assert.equal(t.controls.length, 7)
    assert.equal(t.questions.length, 6)
    assert.equal(t.categories.length, 5)
  }
  assert(!/#start|GPL-3.0|开源创作智能体/.test(html))
})

test("public entry points and the generated graph module work below a project path", async () => {
  assert(!/localhost|127\.0\.0\.1/.test(html))
  assert(html.includes('href="https://github.com/Yuan-ManX/ComfyUI-Agent"'))
  const base = "https://yuan-manx.github.io/ComfyUI-Agent/"
  for (const [, file] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (!file.startsWith("https:")) assert(new URL(file, base).href.startsWith(base), file)
  }
  for (const filename of ["scripts/litegraph.js", "404.html"]) {
    assert((await stat(new URL(filename, source))).size > 500)
  }
})
