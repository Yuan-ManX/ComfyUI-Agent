import { mountGraph } from "./motion.js"
import { works as originals, draft } from "./works.js"
import { locales } from "./locales.js"
const $ = (s) => document.querySelector(s)
const all = (s) => [...document.querySelectorAll(s)]
const icon = (name) => '<svg aria-hidden="true"><use href="./assets/icons.svg#' + name + '"/></svg>'
const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)
const locale = $("#locale")
let saved = new URL(location.href).searchParams.get("lang")
try {
  saved ??= localStorage.getItem("site-lang")
} catch {}
const lang = Object.hasOwn(locales, saved) ? saved : "en"
const t = locales[lang]
locale.value = lang
document.documentElement.lang = lang
document.title = "ComfyUI-Agent · " + t.first + " " + t.second
$('meta[name="description"]').content = t.intro
$(".language span").textContent = lang.split("-")[0].toUpperCase()
locale.onchange = () => {
  const url = new URL(location.href)
  url.searchParams.set("lang", locale.value)
  try {
    localStorage.setItem("site-lang", locale.value)
  } catch {}
  location.replace(url.href)
}
all("[data-t]").forEach((el) => (el.textContent = t[el.dataset.t]))
for (const [i, sel] of [".menu", "#locale", null, null, "#minus", "#fit", "#plus", ".close"].entries()) {
  if (sel) {
    $(sel).setAttribute("aria-label", t.controls[i])
    $(sel).title = t.controls[i]
  }
}
$("#graph").setAttribute("aria-label", t.nodes)
for (const [q, a] of t.questions) {
  const details = document.createElement("details")
  const title = document.createElement("summary"),
    answer = document.createElement("p")
  title.textContent = q
  answer.textContent = a
  details.append(title, answer)
  $(".answers").append(details)
}
const works = originals.map((w, i) => ({
  ...w,
  name: t.titles[i],
  category: t.categories[locales["zh-CN"].categories.indexOf(w.category)],
}))
const header = $("#header")
const menu = $(".menu")
function setMenu(show) {
  header.classList.toggle("open", show)
  menu.setAttribute("aria-expanded", String(show))
  menu.innerHTML = icon(show ? "close" : "menu")
}
menu.onclick = () => setMenu(!header.classList.contains("open"))
document.addEventListener("click", (e) => {
  if (!e.composedPath().includes(menu) && header.classList.contains("open")) setMenu(false)
})
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && header.classList.contains("open")) {
    setMenu(false)
    menu.focus()
  }
})
const navigation = all("nav a")
function onScroll() {
  header.classList.toggle("solid", scrollY > 18)
  const atEnd = Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1
  const current = atEnd
    ? navigation.at(-1)
    : navigation.findLast((a) => $(a.hash).getBoundingClientRect().top <= innerHeight * 0.3)
  for (const a of navigation) {
    if (a === current) a.setAttribute("aria-current", "location")
    else a.removeAttribute("aria-current")
  }
}
window.addEventListener("scroll", onScroll, { passive: true })
window.addEventListener("resize", onScroll)
const hero = $(".hero")
const images = all(".backdrop img")

if (local) {
  $(".launch").href = "http://localhost:4000/"
  $(".launch span").textContent = t.open
  $("#remix").hidden = false
  $("#import-hint").hidden = true
}
let slide = 0,
  timer
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
let paused = reduced.matches
function cycle(n) {
  slide = n % images.length
  hero.dataset.slide = slide
  images.forEach((img, i) => {
    img.classList.toggle("active", i === slide)
    img.style.objectPosition = works[i].focus + " center"
  })
  $("#caption span").textContent = works[slide].name
  all(".meter i").forEach((el, i) => el.classList.toggle("current", slide === i))
}
function playback() {
  clearInterval(timer)
  $("#toggle").innerHTML = icon(paused ? "play" : "pause")
  $("#toggle").setAttribute("aria-label", t.controls[paused ? 3 : 2])
  if (!paused && !document.hidden)
    timer = setInterval(() => {
      if (
        !modal.open &&
        scrollY < hero.offsetHeight &&
        !$("#create").matches(":focus,:hover") &&
        !$("#caption").matches(":focus,:hover")
      )
        cycle(slide + 1)
    }, 6500)
}
$("#toggle").onclick = () => {
  paused = !paused
  playback()
}
document.addEventListener("visibilitychange", playback)
reduced.onchange = () => {
  paused = reduced.matches
  playback()
}
cycle(0)
const modal = $("#artwork")
let activeWork = works[0]
function art(work) {
  const div = document.createElement("div")
  div.className = "print"
  if (work.tile === undefined) {
    const img = new Image()
    img.src = "./assets/" + work.id + ".webp"
    img.alt = work.name
    img.style.objectPosition = work.focus + " center"
    div.append(img)
  } else {
    const tile = document.createElement("div")
    tile.className = "tile"
    tile.style.backgroundImage = "url(./assets/gallery" + (work.tile > 3 ? "2" : "") + ".webp)"
    tile.style.backgroundPosition =
      (work.tile % 2 ? "99.5%" : "0.5%") + " " + (work.tile % 4 >= 2 ? "99.5%" : "0.5%")
    div.append(tile)
  }
  return div
}
const sizes = {
  "16:9": [1280, 720],
  "3:2": [1152, 768],
  "4:3": [1152, 864],
  "1:1": [1024, 1024],
  "3:4": [864, 1152],
  "9:16": [720, 1280],
}
function tunedDraft() {
  const data = draft(activeWork)
  const [width, height] = sizes[$("#ratio").value]
  Object.assign(data[4].inputs, { width, height })
  data[5].inputs.steps = Number($("#steps").value)
  return data
}
function updateControls() {
  const ratio = $("#ratio").value
  const data = tunedDraft()
  const { width, height } = data[4].inputs
  const { steps, seed, cfg } = data[5].inputs
  if (local) {
    const url = new URL($(".launch").href)
    url.hash = new URLSearchParams({ idea: activeWork.id, ratio, steps: String(steps) }).toString()
    $("#remix").href = url.href
  }
  $(".parameters").replaceChildren(
    ...[width + " × " + height, "CFG " + cfg, "Seed " + seed].map((text) => {
      const span = document.createElement("span")
      span.textContent = text
      return span
    }),
  )
}
$("#ratio").onchange = updateControls
$("#steps").onchange = updateControls
function openWork(work) {
  activeWork = work
  $("#ratio").value = work.tile === undefined ? "16:9" : "3:2"
  $("#steps").value = "30"
  updateControls()
  $("#preview").replaceChildren(art(work))
  $("#art-type").textContent = work.category
  $("#art-title").textContent = work.name
  $("#prompt").textContent = work.positive

  modal.showModal()
  modal.scrollTop = 0
}
$(".close").onclick = () => modal.close()
modal.onclick = (e) => {
  if (e.target === modal) modal.close()
}
modal.onclose = () => {
  $(".detail-text small").textContent = ""
}
$("#caption").onclick = () => openWork(works[slide])
$("#download").onclick = () => download(tunedDraft(), activeWork)
function download(graph, work) {
  const blob = new Blob([JSON.stringify(graph, null, 2)], { type: "application/json" })
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = "comfyui-agent-" + work.id + ".json"
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}
const more = $("#more")
let category = t.categories[0],
  expanded = false
function renderGrid() {
  const filtered = works.filter((w) => category === t.categories[0] || category === w.category)
  const items = (expanded ? filtered : filtered.slice(0, 6)).map((w) => {
    const button = document.createElement("button")
    button.className = "gallery-card"
    button.setAttribute("aria-label", w.name)
    button.innerHTML =
      "<span><small>" + w.category + "</small>" + w.name + "</span><i>" + icon("out") + "</i>"
    button.prepend(art(w))
    button.onclick = () => openWork(w)
    return button
  })
  $(".grid").replaceChildren(...items)
  more.hidden = filtered.length <= 6
  more.setAttribute("aria-expanded", String(expanded))
  more.innerHTML = (expanded ? t.less : t.more) + icon("next")
  onScroll()
}
for (const label of [t.categories[0], ...new Set(works.map((w) => w.category))]) {
  const b = document.createElement("button")
  b.textContent = label
  b.setAttribute("aria-pressed", String(label === category))
  b.onclick = () => {
    category = label
    expanded = false
    all(".filters button").forEach((el) => el.setAttribute("aria-pressed", String(b === el)))
    renderGrid()
  }
  $(".filters").append(b)
}
more.onclick = () => {
  expanded = !expanded
  renderGrid()
  if (!expanded) $("#gallery").scrollIntoView()
}
renderGrid()
$("[data-copy]").onclick = async () => {
  const msg = $(".detail-text small")
  try {
    await navigator.clipboard.writeText($("#prompt").textContent)
    msg.textContent = t.copied
  } catch {
    window.getSelection().selectAllChildren($("#prompt"))
    msg.textContent = t.manual
  }
}
playback()
onScroll()
const showWorkflow = mountGraph(works.slice(0, 3), download)
$("#create").onclick = () => showWorkflow(works[slide])
