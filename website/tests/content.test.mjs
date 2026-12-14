import { test } from "node:test"
import { readFile, stat } from "node:fs/promises"
import assert from "node:assert/strict"
import { works, draft } from "../public/scripts/works.js"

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
    const file = work.tile === undefined ? work.id : work.tile < 4 ? "gallery" : "gallery2"
    assert((await stat(new URL("assets/" + file + ".webp", source))).size > 1000)
  }
})
test("every work exports an independent seven-node API graph with complete connections", () => {
  assert.equal(new Set(works.map((w) => w.id)).size, works.length)
  for (const w of works) {
    const g = draft(w)
    assert.equal(Object.keys(g).length, 7)
    assert(w.positive)
    assert(Number.isInteger(w.category) && w.category > 0 && w.category < locales.en.categories.length)
    assert.equal(g[2].inputs.text, w.positive)
    assert.equal(g[5].inputs.seed, w.seed)
    assert.equal(g[7].class_type, "SaveImage")
    assert.equal(g[4].inputs.width % 8, 0)
    assert.equal(g[4].inputs.height % 8, 0)
    for (const [id, node] of Object.entries(g)) {
      for (const input of Object.values(node.inputs)) {
        if (!Array.isArray(input)) continue
        assert(g[input[0]] && Number(input[0]) < Number(id))
        assert(Number.isInteger(input[1]) && input[1] >= 0)
      }
    }
    g[1].inputs.ckpt_name = "custom"
    assert.equal(draft(w)[1].inputs.ckpt_name, "")
  }
})
test("site content has no private credentials or runtime API dependencies", async () => {
  const files = [
    "index.html",
    "scripts/works.js",
    "scripts/main.js",
    "scripts/locales.js",
    "scripts/motion.js",
    "styles/studio.css",
    "styles/site.css",
  ]
  for (const file of files) {
    const text = await readFile(new URL(file, source), "utf8")
    assert(!text.includes("/api/") && !text.includes("sk-proj-"))
  }
})

import { locales } from "../public/scripts/locales.js"
test("all locales cover navigation, artwork, controls and FAQ", () => {
  const keys = [...html.matchAll(/data-t="([^"]+)"/g)].map((m) => m[1])
  assert.equal(Object.keys(locales).length, 5)
  for (const t of Object.values(locales)) {
    for (const key of keys) assert(t[key], key)
    assert.equal(t.titles.length, works.length)
    assert.equal(t.controls.length, 8)
    assert.equal(t.questions.length, 6)
    assert.equal(t.categories.length, 5)
  }
  assert(!/#start|GPL-3.0|开源创作智能体/.test(html))
})

test("public entry points and the generated graph module work below a project path", async () => {
  assert(!/localhost|127\.0\.0\.1/.test(html))
  assert(html.includes('href="https://github.com/Yuan-ManX/ComfyUI-Agent#quick-start"'))
  const base = "https://yuan-manx.github.io/ComfyUI-Agent/"
  for (const [, file] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (!file.startsWith("https:")) assert(new URL(file, base).href.startsWith(base), file)
  }
  for (const filename of ["scripts/litegraph.js", "404.html"]) {
    assert((await stat(new URL(filename, source))).size > 500)
  }
})
