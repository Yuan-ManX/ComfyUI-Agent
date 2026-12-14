import { draft } from "./works.js"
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
export function mountGraph(works, download) {
  const canvas = $("#graph"),
    graph = new LGraph()
  const view = new LGraphCanvas(canvas, graph, { skip_events: true, skip_render: true })
  view.background_image = ""
  view.clear_background_color = ""
  view.render_canvas_border = false
  view.render_shadows = false
  view.show_info = false
  Object.assign(LGraphCanvas.link_type_colors, colors)
  Object.assign(view.default_connection_color_byType, colors)
  const nodes = []
  let data, current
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
      let line = "",
        y = 52
      for (const word of data[id].inputs.text.split(" ")) {
        if (ctx.measureText(line + word).width > 248) {
          ctx.fillText(line, 18, y)
          y += 19
          line = ""
        }
        line += word + " "
      }
      ctx.fillText(line, 18, y)
    }
  }
  nodes[6].onDrawForeground = (ctx) => {
    if (!img.naturalWidth) return
    const side = img.naturalHeight
    ctx.drawImage(
      img,
      ((img.naturalWidth - side) * parseFloat(current.focus)) / 100,
      0,
      side,
      side,
      10,
      67,
      232,
      232,
    )
  }
  const presets = works.map((w) => {
    const b = document.createElement("button")
    b.textContent = w.name
    b.onclick = () => load(w)
    $(".presets").append(b)
    return b
  })
  function load(w) {
    current = w
    data = draft(w)
    $("#graph-title").textContent = w.name + ".json"
    presets.forEach((b, i) => b.setAttribute("aria-pressed", String(works[i] === w)))
    img.src = "./assets/" + w.id + ".webp"
    $("#sampling").value = data[5].inputs.steps
    sync()
  }
  function sync() {
    data[5].inputs.steps = Number($("#sampling").value)
    $("output").textContent = data[5].inputs.steps
    nodes.forEach((node, i) =>
      node.widgets?.forEach((widget) => (widget.value = data[i + 1].inputs[widget.name] || "—")),
    )
    draw()
  }
  $("#sampling").oninput = sync
  $("#export").onclick = () => download(data, current)
  let scale = 1
  function fit(factor = 1) {
    const width = canvas.clientWidth,
      height = canvas.clientHeight,
      dpr = devicePixelRatio
    view.resize(Math.round(width * dpr), Math.round(height * dpr))
    scale = Math.max(0.6, Math.min(4, factor))
    const k = Math.min(width / 1284, height / 660) * scale
    view.ds.scale = k
    view.ds.offset = [width / 2 / k - 642, height / 2 / k - 330]
    $("#fit").textContent = Math.round(scale * 100) + "%"
    draw()
  }
  function reset() {
    nodes.forEach((node, i) => (node.pos = layout[i].slice(1, 3)))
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
  load(works[0])
  new ResizeObserver(() => fit()).observe(canvas.parentElement)
  return load
}
