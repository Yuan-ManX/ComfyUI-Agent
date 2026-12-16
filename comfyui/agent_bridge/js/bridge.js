import { app } from "../../scripts/app.js"

const allowed = new Set(["http://localhost:4000", "http://127.0.0.1:4000"])
const channel = "comfy-agent-v1"
const key = (value) =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  )

app.registerExtension({
  name: "ComfyUI.AgentBridge",
  setup() {
    if (window.parent === window) return
    const api = window.comfyAPI?.api?.api
    let host, baseline, previous, context, pendingRead
    let busy = false
    const reply = (type, payload = {}) => {
      if (host) window.parent.postMessage({ channel, type, ...payload }, host)
    }
    const snapshot = async () => (await app.graphToPrompt()).output
    // The queue response is authoritative. Never resubmit a native run through the studio.
    if (api?.queuePrompt) {
      const submit = api.queuePrompt.bind(api)
      api.queuePrompt = async (...args) => {
        const session = context
        const result = await submit(...args)
        if (result?.prompt_id && session) reply("queued", { job: result.prompt_id, session })
        return result
      }
    }

    let timer
    api?.addEventListener("graphChanged", () => {
      clearTimeout(timer)
      timer = setTimeout(async () => {
        if (busy || baseline === undefined) return
        try {
          const current = key(await snapshot())
          if (!busy) reply("dirty", { value: current !== baseline })
        } catch {
          reply("dirty", { value: true })
        }
      }, 220)
    })

    // Change ordinary widgets and links in place to retain the user's viewport and groups.
    function patch(graph) {
      if (!previous || !app.graph || key(Object.keys(graph)) !== key(Object.keys(previous))) return false
      const edits = []
      for (const [id, item] of Object.entries(graph)) {
        const old = previous[id]
        const node = app.graph.getNodeById(Number(id))
        if (
          !node ||
          node.type !== item.class_type ||
          key(old._meta) !== key(item._meta) ||
          key(Object.keys(item.inputs).sort()) !== key(Object.keys(old.inputs).sort())
        )
          return false
        for (const [name, value] of Object.entries(item.inputs)) {
          if (key(value) === key(old.inputs[name])) continue
          if (Array.isArray(value)) {
            const source = app.graph.getNodeById(Number(value[0]))
            const slot = node.inputs.findIndex((input) => input.name === name)
            if (!source?.outputs?.[value[1]] || slot < 0) return false
            edits.push(() => source.connect(value[1], node, slot))
          } else {
            const widget = node.widgets?.find((w) => w.name === name)
            if (!widget || Array.isArray(old.inputs[name]) || typeof value === "object") return false
            edits.push(() => {
              widget.value = value
              widget.callback?.(value)
              return true
            })
          }
        }
      }
      if (edits.length) {
        app.graph.beforeChange()
        try {
          for (const edit of edits) if (!edit()) return false
        } finally {
          app.graph.afterChange()
          app.graph.setDirtyCanvas(true, true)
        }
      }
      return true
    }

    let fontThreshold
    function fit() {
      const canvas = app.canvas
      const nodes = app.graph?.nodes
      if (!canvas?.ds?.fitToBounds || !nodes?.length) return
      // Small embedded canvases still need their node labels at fit-to-view zoom.
      if (typeof canvas.min_font_size_for_lod === "number") {
        fontThreshold ??= canvas.min_font_size_for_lod
        canvas.min_font_size_for_lod = nodes.length <= 12 ? 0 : fontThreshold
      }
      // Use a compact four-column layout for the studio's seven-node starter.
      const ordered = Array.from({ length: 7 }, (_, i) => app.graph.getNodeById(i + 1))
      const template = [
        "CheckpointLoaderSimple",
        "CLIPTextEncode",
        "CLIPTextEncode",
        "EmptyLatentImage",
        "KSampler",
        "VAEDecode",
        "SaveImage",
      ]
      if (nodes.length === 7 && ordered.every((node, i) => node?.type === template[i])) {
        const [model, positive, negative, latent, sampler, decode, save] = ordered
        let x = 0
        for (const column of [[model], [positive, negative, latent], [sampler], [decode, save]]) {
          let y = -column.reduce((sum, n) => sum + n.size[1] + 80, 0) / 2
          for (const node of column) {
            node.pos = [x, y]
            y += node.size[1] + 80
          }
          x += Math.max(...column.map((n) => n.size[0])) + 78
        }
      }
      const x = Math.min(...nodes.map((n) => n.pos[0])) - 160
      const y = Math.min(...nodes.map((n) => n.pos[1])) - 120
      const right = Math.max(...nodes.map((n) => n.pos[0] + n.size[0])) + 60
      const bottom = Math.max(...nodes.map((n) => n.pos[1] + n.size[1])) + 60
      canvas.ds.fitToBounds([x, y, right - x, bottom - y], {
        zoom: Math.min(0.98, (right - x) / Math.max(canvas.canvas.clientWidth, 1)),
      })
      canvas.setDirty(true, true)
    }

    window.addEventListener("message", async ({ source, origin, data }) => {
      if (source !== window.parent || !allowed.has(origin) || data?.channel !== channel) return
      const { type, id, graph, session } = data
      if (type === "hello") {
        host = origin
        return reply("ready", { live: true })
      }
      if (host !== origin) return
      if (type === "saved" && pendingRead?.id === id) {
        baseline = key(pendingRead.graph)
        previous = pendingRead.graph
        pendingRead = undefined
        context = session
        return
      }
      if (!["push", "sync", "pull"].includes(type)) return
      if (busy) return reply("error", { id })
      busy = true
      try {
        if (type === "pull") {
          pendingRead = { id, graph: await snapshot() }
          reply("graph", pendingRead)
          return
        }
        if (type === "sync" && baseline !== undefined && key(await snapshot()) !== baseline)
          return reply("conflict", { id })
        if (type === "push" || context?.id !== session?.id || !patch(graph)) {
          await app.loadApiJson(structuredClone(graph), "agent-workflow.json")
          requestAnimationFrame(() => requestAnimationFrame(fit))
        }
        previous = graph
        context = session
        baseline = key(await snapshot())
        reply("loaded", { id })
      } catch {
        reply("error", { id })
      } finally {
        busy = false
      }
    })
  },
})
