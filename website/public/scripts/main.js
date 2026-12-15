import { mountGraph } from "./motion.js"
import { works as originals, draft, sizes, featured, artworkUrl } from "./works.js"
import { locales } from "./locales.js"
const $ = (s) => document.querySelector(s)
const all = (s) => [...document.querySelectorAll(s)]
const icon = (name) => '<svg aria-hidden="true"><use href="./assets/icons.svg#' + name + '"/></svg>'
const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)
const locale = $("#locale")
const saved = new URL(location.href).searchParams.get("lang")
const lang = Object.hasOwn(locales, saved) ? saved : "en"
const t = locales[lang]
locale.value = lang
document.documentElement.lang = lang
document.title = "ComfyUI-Agent · " + t.eyebrow
$('meta[name="description"]').content = t.intro
$(".language span").textContent = lang.split("-")[0].toUpperCase()
locale.onchange = () => {
  const url = new URL(location.href)
  if (locale.value === "en") url.searchParams.delete("lang")
  else url.searchParams.set("lang", locale.value)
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
  category: t.categories[w.category],
}))
const header = $("#header")
const menu = $(".menu")
function setMenu(show) {
  header.classList.toggle("open", show)
  menu.setAttribute("aria-expanded", String(show))
  menu.innerHTML = icon(show ? "close" : "menu")
}
const triggers = all(".fly>button, #options")
function reveal(active) {
  for (const btn of triggers) {
    const open = btn === active
    btn.setAttribute("aria-expanded", String(open))
    document.getElementById(btn.getAttribute("aria-controls")).hidden = !open
  }
}
menu.onclick = () => {
  reveal()
  setMenu(!header.classList.contains("open"))
}
for (const btn of triggers)
  btn.onclick = () => reveal(btn.getAttribute("aria-expanded") === "true" ? null : btn)
document.addEventListener("click", (e) => {
  if (e.target.closest(".fly>button,#options,#settings")) return
  reveal()
  if (!e.composedPath().includes(menu) && header.classList.contains("open")) setMenu(false)
})
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || modal.open) return
  const opened = triggers.find((btn) => btn.getAttribute("aria-expanded") === "true")
  if (opened) {
    reveal()
    opened.focus()
  } else if (header.classList.contains("open")) {
    setMenu(false)
    menu.focus()
  }
})
$("#options").setAttribute("aria-label", t.settings)
$("#options").title = t.settings
const navigation = all('nav a[href^="#"]')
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
const scenes = featured.map((index, i) => ({ ...works[index], caption: t.captions[i] }))
const slides = scenes.map((w, i) => {
  const card = $("#scene-card").content.firstElementChild.cloneNode(true)
  card.setAttribute("aria-label", w.name)
  card.prepend(art(w))
  card.querySelector(".short-prompt").textContent = w.caption
  card.querySelector(".seed").textContent = w.seed
  card.querySelector(".caption").prepend(w.name)
  card.onclick = () => (i === slide ? openWork(w) : choose(i))
  $(".reel").append(card)
  const tab = document.createElement("button")
  tab.textContent = t.tabs[i]
  tab.onclick = () => choose(i)
  $(".meter").append(tab)
  return card
})
const tabs = all(".meter button")
function choose(i) {
  cycle(i)
  playback()
}
for (const [id, delta] of [
  ["previous", -1],
  ["next", 1],
]) {
  const el = $("#" + id)
  el.setAttribute("aria-label", t[id])
  el.onclick = () => choose(slide + delta)
}
let touch
$(".reel").ontouchstart = (e) => (touch = e.touches[0])
$(".reel").ontouchend = (e) => {
  const dx = e.changedTouches[0].clientX - touch.clientX
  if (Math.abs(dx) > Math.max(45, Math.abs(e.changedTouches[0].clientY - touch.clientY)))
    choose(slide - Math.sign(dx))
}
for (const work of works) {
  const button = document.createElement("button")
  button.append(art(work), work.name)
  button.onclick = () => openWork(work)
  $(".strip").append(button)
}
for (const btn of all("[data-art]")) {
  const w = works[Number(btn.dataset.art)]
  btn.setAttribute("aria-label", w.name)
  btn.onclick = () => {
    openWork(w)
    if (btn.classList.contains("aspect-photo")) {
      $("#ratio").value = "9:16"
      updateControls()
    }
  }
}

if (local) {
  $(".launch").href = "http://localhost:4000/"
  $(".launch span").textContent = t.open
  $("#remix").hidden = false
  $("#import-hint").hidden = true
}
const scene = $("#scene"),
  format = $("#format"),
  quality = $("#quality")
scene.placeholder = t.placeholder
scene.setAttribute("aria-label", t.prompt)
format.setAttribute("aria-label", t.ratio)
quality.setAttribute("aria-label", t.steps)
for (const ratio of Object.keys(sizes)) format.add(new Option(ratio, ratio))
for (const step of [10, 20, 30, 40, 50]) quality.add(new Option(step + " " + t.steps, step))
quality.value = "30"
const examples = scenes.map((w, i) => {
  const btn = document.createElement("button")
  btn.type = "button"
  btn.append(art(w), w.name)
  btn.onclick = () => {
    scene.value = w.positive
    cycle(i)
    scene.scrollTop = 0
    reveal()
    scene.focus({ preventScroll: true })
    playback()
  }
  $(".examples").append(btn)
  return btn
})
let slide = 0,
  timer
const reduced = matchMedia("(prefers-reduced-motion: reduce)")
let paused = reduced.matches
function cycle(n) {
  slide = (n + slides.length) % slides.length
  hero.dataset.slide = slide
  selectExample()
  const word = $("#changing")
  word.textContent = t.headlines[slide]
  if (!reduced.matches && word.animate)
    word.animate(
      [
        { opacity: 0.5, transform: "translateY(5px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 380 },
    )
  slides.forEach((card, i) => {
    const offset = (i - slide + slides.length) % slides.length
    const position =
      offset === 0 ? "center" : offset === 1 ? "right" : offset === slides.length - 1 ? "left" : "hidden"
    card.hidden = position === "hidden"
    const old = card.dataset.position
    // The offscreen card wraps around without crossing the visible slide.
    card.classList.toggle(
      "wrap-slide",
      Boolean(old && old !== "center" && position !== "center" && position !== old),
    )
    card.dataset.position = position
    card.tabIndex = offset === 0 ? 0 : -1
    tabs[i].setAttribute("aria-pressed", String(offset === 0))
  })
  const bar = $(".meter")
  const tab = tabs[slide]
  bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2
}
function selectExample() {
  const text = scene.value.trim()
  examples.forEach((btn, i) =>
    btn.setAttribute("aria-pressed", String(text ? text === scenes[i].positive : slide === i)),
  )
}
function resizePrompt() {
  scene.style.height = "auto"
  if (scene.value) scene.style.height = Math.min(scene.scrollHeight, 120) + "px"
}
scene.oninput = () => {
  selectExample()
  resizePrompt()
}
scene.onfocus = resizePrompt
function playback() {
  clearInterval(timer)
  $("#toggle").innerHTML = icon(paused ? "play" : "pause")
  $("#toggle").setAttribute("aria-label", t.controls[paused ? 3 : 2])
  if (!paused && !document.hidden)
    timer = setInterval(() => {
      if (
        !modal.open &&
        scrollY < hero.offsetHeight &&
        !header.classList.contains("open") &&
        !$("#builder").matches(":focus-within,:hover") &&
        !$(".showcase").matches(":hover") &&
        !$(".frame:focus-visible")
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
    img.src = artworkUrl(work)
    img.alt = ""
    img.style.objectPosition = work.focus + " center"
    div.append(img)
  } else {
    const tile = document.createElement("div")
    tile.className = "tile"
    tile.style.backgroundImage = "url(" + artworkUrl(work) + ")"
    tile.style.backgroundPosition =
      (work.tile % 2 ? "99.5%" : "0.5%") + " " + (work.tile % 4 >= 2 ? "99.5%" : "0.5%")
    div.append(tile)
  }
  return div
}
function tunedDraft() {
  return draft(activeWork, $("#ratio").value, Number($("#steps").value))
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
for (const label of t.categories) {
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
  if (label !== t.categories[0])
    for (const list of [$("#cases"), $("#footer-cases")]) {
      const link = document.createElement("a")
      link.href = "#gallery"
      link.textContent = label
      link.onclick = () => b.click()
      list.append(link)
    }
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
$("#edit").setAttribute("aria-label", t.edit)
$("#export").setAttribute("aria-label", t.download)
$("#sampling").setAttribute("aria-label", t.steps)
let custom
const showWorkflow = mountGraph(scenes, download, t, (work, ratio, steps, prompt) => {
  scene.value = prompt
  format.value = ratio
  quality.value = String(steps)
  if (work.id !== "draft") cycle(scenes.indexOf(work))
  else selectExample()
  $("#overview").scrollIntoView()
  scene.focus({ preventScroll: true })
})
$("#sample").onclick = () => {
  scene.value = scenes[slide].positive
  resizePrompt()
  selectExample()
  build()
}
function build() {
  reveal()
  const text = scene.value.trim()
  const sample = !text ? scenes[slide] : scenes.find((w) => w.positive === text)
  if (!sample && text !== custom?.positive) {
    custom = {
      id: "draft",
      name: t.custom,
      positive: text,
      seed: crypto.getRandomValues(new Uint32Array(1))[0],
    }
  }
  showWorkflow(sample ?? custom, format.value, Number(quality.value))
  $("#features").scrollIntoView()
  $("#edit").focus({ preventScroll: true })
}
$("#builder").onsubmit = (e) => {
  e.preventDefault()
  build()
}
scene.onkeydown = (e) => {
  if (e.key === "Enter" && !e.isComposing && !e.shiftKey) {
    e.preventDefault()
    build()
  }
}
