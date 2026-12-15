import { draft, sizes, artworkUrl } from "./works.js"
import { LGraph, LGraphCanvas, LGraphNode } from "./litegraph.js"

const colors = {
  MODEL: "#b79af1",
  CLIP: "#facc57",
  VAE: "#ff8787",
  CONDITIONING: "#f2ad63",
  LATENT: "#f299ce",
  IMAGE: "#69bbf6",
}
const layout = [
  ["Load Checkpoint", 30, 255, 234, 132, ["MODEL", "CLIP", "VAE"]],
  ["CLIP Text Encode (Positive)", 338, 83, 290, 166, ["CONDITIONING"]],
  ["CLIP Text Encode (Negative)", 338, 316, 290, 115, ["CONDITIONING"]],
  ["Empty Latent Image", 338, 495, 290, 112, ["LATENT"]],
  ["KSampler", 690, 179, 242, 273, ["LATENT"]],
  ["VAE Decode", 1000, 83, 252, 62, ["IMAGE"]],
  ["Save Image", 1000, 215, 252, 310, []],
]
const $ = (s) => document.querySelector(s)
export function mountGraph(works, download, t, edit) {
  const canvas = $("#graph"),
    graph = new LGraph()
  const view = new LGraphCanvas(canvas, graph, { skip_events: true, skip_render: true })
  view.background_image = ""
  view.clear_background_color = ""
  view.render_canvas_border = false
  view.render_shadows = false
  view.low_quality_zoom_threshold = 0
  view.show_info = false
  Object.assign(LGraphCanvas.link_type_colors, colors)
  Object.assign(view.default_connection_color_byType, colors)
  const nodes = []
  let data, current, original, revision
  const img = new Image()
  const draw = () => view.draw(true, true)
  img.onload = draw
  for (const [i, [title, x, y, w, h, ports]] of layout.entries()) {
    const node = new LGraphNode(title)
    node.pos = [x, y]
    node.color = i === 1 ? "#273d33" : i === 2 ? "#452b31" : "#34363a"
    node.bgcolor = i === 1 ? "#1e3029" : i === 2 ? "#352327" : "#242529"
    for (const port of ports) node.addOutput(port, port)
    graph.add(node)
    nodes.push(node)
  }
  const base = draft(works[0])
  for (const [id, n] of Object.entries(base)) {
    const node = nodes[id - 1]
    for (const [key, value] of Object.entries(n.inputs)) {
      if (Array.isArray(value)) {
        const [from, slot] = value
        node.addInput(key, layout[from - 1][5][slot])
        nodes[from - 1].connect(slot, node, node.inputs.length - 1)
      } else if (key !== "text") {
        node.addWidget(typeof value === "number" ? "number" : "text", key, value || "—", null, {
          precision: key === "denoise" ? 2 : 0,
        })
      }
    }
    node.size = layout[id - 1].slice(3, 5)
  }
  for (const id of [2, 3]) {
    nodes[id - 1].onDrawForeground = (ctx) => {
      ctx.fillStyle = "#141517"
      ctx.fillRect(9, 33, 272, layout[id - 1][4] - 44)
      ctx.font = "14px sans-serif"
      ctx.fillStyle = "#e5e6ea"
      ctx.textAlign = "left"
      const lines = []
      let line = ""
      for (const char of data[id].inputs.text) {
        if (char === "\n") {
          lines.push(line)
          line = ""
        } else {
          if (ctx.measureText(line + char).width > 249) {
            const space = line.lastIndexOf(" ")
            const split = space > line.length / 2 ? space + 1 : line.length
            lines.push(line.slice(0, split))
            line = line.slice(split)
          }
          line += char
        }
        if (lines.length === 6) break
      }
      lines.push(line)
      lines
        .slice(0, 6)
        .forEach((text, i) =>
          ctx.fillText(i === 5 && lines.length > 6 ? text.slice(0, -2) + "…" : text, 18, 52 + i * 18),
        )
    }
  }
  nodes[6].onDrawForeground = (ctx) => {
    ctx.textAlign = "center"
    ctx.font = "14px sans-serif"
    ctx.fillStyle = "#bdcbe1"
    if (current.id === "draft" || data[2].inputs.text !== current.positive) {
      ctx.fillStyle = "#161a20"
      ctx.fillRect(10, 67, 232, 232)
      ctx.fillStyle = "#87caff"
      ctx.fillText(t.run, 126, 178, 214)
      ctx.fillStyle = "#bdcbe1"
      const { width, height } = data[4].inputs
      ctx.fillText(width + " × " + height, 126, 205)
      return
    }
    if (!img.naturalWidth || !img.complete) return
    const tile = current.tile
    const columns = tile === undefined ? 1 : 2
    const width = img.naturalWidth / columns,
      side = img.naturalHeight / columns
    const x =
      tile === undefined
        ? ((width - side) * parseFloat(current.focus)) / 100
        : (tile % 2) * width + (width - side) / 2
    const y = tile === undefined ? 0 : Math.floor((tile % 4) / 2) * side
    ctx.drawImage(img, x, y, side, side, 10, 67, 232, 232)
    ctx.fillStyle = "#111722df"
    ctx.fillRect(10, 273, 232, 26)
    ctx.fillStyle = "white"
    ctx.fillText(t.sample, 126, 291)
  }
  const sessions = new Map()
  const presets = works.map((w) => {
    const b = document.createElement("button")
    b.textContent = w.name
    b.onclick = () => switchTo(w)
    $(".presets").append(b)
    return b
  })
  const custom = document.createElement("button")
  custom.textContent = t.custom
  const reply = (text) => ($("#response").textContent = text)
  function switchTo(w, initial) {
    if (current)
      sessions.set(current.id, { original, data, revision, message: $("#response").textContent })
    const saved = initial ? null : sessions.get(w.id)
    original = initial ?? saved?.original ?? draft(w)
    revision = saved?.revision ?? 1
    reply(saved?.message ?? t.ready)
    current = w
    data = saved?.data ?? structuredClone(original)
    $("#rewrite").value = ""
    $("#revise button").disabled = true
    presets.forEach((b, i) => b.setAttribute("aria-pressed", String(works[i] === w)))
    custom.setAttribute("aria-pressed", String(w.id === "draft"))
    if (w.id === "draft") {
      if (!custom.isConnected) $(".presets").append(custom)
      custom.onclick = () => switchTo(w)
    }
    if (w.id !== "draft") img.src = artworkUrl(w)
    const selected = w.id === "draft" ? custom : presets[works.indexOf(w)]
    const bar = $(".presets")
    bar.scrollLeft = selected.offsetLeft - (bar.clientWidth - selected.offsetWidth) / 2
    reset()
    sync()
  }
  function sync() {
    const prompt = data[2].inputs.text
    $("#request").textContent = prompt === current.positive && current.caption ? current.caption : prompt
    $("#sampling").value = data[5].inputs.steps
    $("#rev").textContent = "v" + revision
    $("#portrait").disabled = data[4].inputs.width === 720 && data[4].inputs.height === 1280
    $("#restore").disabled = JSON.stringify(data) === JSON.stringify(original)
    $("output").textContent = data[5].inputs.steps
    nodes.forEach((node, i) =>
      node.widgets?.forEach((widget) => {
        const value = data[i + 1].inputs[widget.name]
        widget.value = value === "" ? "—" : value
      }),
    )
    draw()
  }
  const rewrite = $("#rewrite")
  rewrite.placeholder = t.rewrite
  rewrite.setAttribute("aria-label", t.prompt)
  $("#revise button").setAttribute("aria-label", t.edit)
  rewrite.oninput = () => ($("#revise button").disabled = !rewrite.value.trim())
  rewrite.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing && !e.shiftKey) {
      e.preventDefault()
      $("#revise").requestSubmit()
    }
  }
  $("#revise").onsubmit = (e) => {
    e.preventDefault()
    if (!rewrite.value.trim()) return
    data[2].inputs.text = rewrite.value.trim()
    rewrite.value = ""
    rewrite.oninput()
    revision++
    reply(t.rewritten)
    sync()
  }
  const expand = $("#expand")
  function setExpanded(active) {
    $(".player").classList.toggle("canvas-only", active)
    expand.setAttribute("aria-pressed", String(active))
    expand.title = active ? t.collapse : t.expand
    expand.setAttribute("aria-label", expand.title)
  }
  setExpanded(false)
  expand.onclick = () => setExpanded(expand.getAttribute("aria-pressed") !== "true")
  $("#sampling").oninput = () => {
    data[5].inputs.steps = Number($("#sampling").value)
    revision++
    reply(t.updated)
    sync()
  }
  $("#portrait").onclick = () => {
    const [width, height] = sizes["9:16"]
    Object.assign(data[4].inputs, { width, height })
    revision++
    reply(t.vertical)
    sync()
  }
  $("#restore").onclick = () => {
    data = structuredClone(original)
    revision++
    reply(t.restored)
    sync()
  }
  $("#check").onclick = () => {
    const valid = Object.entries(base).every(([id, node]) =>
      Object.entries(node.inputs).every(([name, expected]) => {
        if (!Array.isArray(expected)) return true
        const link = data[id]?.inputs[name]
        return (
          Array.isArray(link) &&
          link[0] === expected[0] &&
          link[1] === expected[1] &&
          data[link[0]]?.class_type === base[link[0]].class_type
        )
      }),
    )
    reply(valid ? t.checked : t.hint)
  }
  $("#edit").onclick = () => {
    const { width, height } = data[4].inputs
    const ratio = Object.keys(sizes).find((r) => sizes[r][0] === width && sizes[r][1] === height)
    edit(current, ratio, data[5].inputs.steps, data[2].inputs.text)
  }
  $("#export").onclick = () => {
    download(data, current)
    reply(t.hint)
  }
  // At narrow widths the same seven nodes flow down two columns.
  const compactPositions = [
    [36, 68],
    [358, 68],
    [358, 304],
    [36, 292],
    [40, 515],
    [370, 520],
    [370, 667],
  ]
  let compact,
    scale = 1
  function fit(factor = 1) {
    const width = canvas.clientWidth,
      height = canvas.clientHeight,
      dpr = devicePixelRatio
    if (!width || !height) return
    const narrow = width / height < 1.18
    if (compact !== narrow) {
      compact = narrow
      nodes.forEach((node, i) => (node.pos = compact ? [...compactPositions[i]] : layout[i].slice(1, 3)))
    }
    view.resize(Math.round(width * dpr), Math.round(height * dpr))
    // LiteGraph scales the backing layer. Match its transform on the node layer.
    canvas.getContext("2d").setTransform(dpr, 0, 0, dpr, 0, 0)
    scale = Math.max(0.6, Math.min(4, factor))
    const [w, h] = compact ? [684, 1016] : [1284, 660]
    const k = Math.min(width / w, height / h) * scale
    view.ds.scale = k
    view.ds.offset = [width / 2 / k - w / 2, height / 2 / k - h / 2]
    $("#fit").textContent = Math.round(scale * 100) + "%"
    draw()
  }
  function reset() {
    compact = undefined
    fit()
  }
  $("#fit").onclick = reset
  $("#plus").onclick = () => fit(scale * 1.25)
  $("#minus").onclick = () => fit(scale / 1.25)
  let dragging = null
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary) return
    canvas.setPointerCapture(e.pointerId)
    const { scale, offset } = view.ds
    dragging = graph.getNodeOnPos(e.offsetX / scale - offset[0], e.offsetY / scale - offset[1])
  }
  canvas.onpointermove = (e) => {
    if (!canvas.hasPointerCapture(e.pointerId)) return
    const pos = dragging?.pos ?? view.ds.offset
    pos[0] += e.movementX / view.ds.scale
    pos[1] += e.movementY / view.ds.scale
    draw()
  }
  canvas.ondblclick = reset
  switchTo(works[0])
  new ResizeObserver(() => fit()).observe(canvas.parentElement)
  return (work, ratio, steps) => switchTo(work, draft(work, ratio, steps))
}
