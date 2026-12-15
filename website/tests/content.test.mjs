import { test } from "node:test"
import { readFile, readdir, stat } from "node:fs/promises"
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
test("the public directory contains no workflow files or export paths", async () => {
  for (const file of await readdir(source, { recursive: true })) {
    assert.doesNotMatch(file, /\.(json|jsonl|zip)$/i)
    // LiteGraph provides generic serialization helpers. It contains no project graphs.
    if (!/\.(?:m?js|html|svg|css)$/i.test(file) || file === "scripts/litegraph.js") continue
    const content = await readFile(new URL(file, source), "utf8")
    assert.doesNotMatch(
      content,
      /class_type|ckpt_name|application\/json|\.json\b|JSON\.stringify|createObjectURL|new Blob|\bdownload\b|draft-source/i,
      file,
    )
  }
  assert.equal(new Set(works.map((w) => w.id)).size, works.length)
  for (const w of works) {
    assert(Object.keys(w).every((key) => ["id", "category", "focus", "tile"].includes(key)))
    assert(Number.isInteger(w.category) && w.category > 0 && w.category < locales.en.categories.length)
  }
})
test("published artwork has no embedded prompt or workflow metadata", async () => {
  const assets = new URL("assets/", source)
  for (const file of await readdir(assets, { recursive: true })) {
    if (!/\.(png|webp)$/i.test(file)) continue
    const image = await readFile(new URL(file, assets))
    const png = /\.png$/i.test(file)
    // PNG can store workflows in text chunks. WebP can store them in EXIF or XMP.
    for (let offset = png ? 8 : 12; offset < image.length;) {
      const start = png ? offset + 4 : offset
      const type = image.toString("ascii", start, start + 4)
      assert(
        !["tEXt", "zTXt", "iTXt", "eXIf", "EXIF", "XMP "].includes(type),
        file + " contains " + type,
      )
      const size = png ? image.readUInt32BE(offset) : image.readUInt32LE(offset + 4)
      offset += size + (png ? 12 : 8 + (size % 2))
    }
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
