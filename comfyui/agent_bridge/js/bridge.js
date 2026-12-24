import { app } from "../../scripts/app.js"

const allowed = new Set(["http://localhost:6100", "http://127.0.0.1:6100"])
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

let branchMenu = () => []
app.registerExtension({
  name: "ComfyUI-Agent.StudioCanvas",
  getNodeMenuItems(node) {
    return branchMenu(node)
  },
  setup() {
    if (window.parent === window) return
    const api = window.comfyAPI?.api?.api
    // Keep the native actions within reach beside the tool rail on narrow screens.
    const style = document.createElement("style")
    style.textContent = `
      @media (max-width: 470px) {
        .floating-panel:has(> .actionbar-container) {
          max-width: calc(100vw - 82px);
          overflow-x: auto;
          overscroll-behavior-x: contain;
          scrollbar-width: thin;
        }
        .actionbar-container { min-width: max-content }
      }
    `
    document.head.append(style)
    const previewLabels = {
      en: "Preview",
      "zh-CN": "示例预览",
      ja: "プレビュー",
      ko: "미리 보기",
      es: "Ejemplo",
    }
    let language = "en"
    let localizing = Promise.resolve()
    let host, baseline, previous, context, pendingRead
    let busy = false
    const reply = (type, payload = {}) => {
      if (host) window.parent.postMessage({ channel, type, ...payload }, host)
    }
    const variation = {
      en: "Create variation",
      "zh-CN": "另做一版",
      ja: "別案を作成",
      ko: "다른 버전 만들기",
      es: "Crear variación",
    }
    const effects = {
      en: "Compare effects",
      "zh-CN": "效果对照",
      ja: "効果を比較",
      ko: "효과 비교",
      es: "Comparar efectos",
    }
    const labels = {
      en: "Edit this output",
      "zh-CN": "单独编辑输出",
      ja: "この出力を編集",
      ko: "이 출력만 편집",
      es: "Editar esta salida",
    }
    branchMenu = (node) => {
      if (!context || busy || !["PreviewImage", "SaveImage"].includes(node?.type)) return []
      const session = context
      return [
        ["branch", labels],
        ["variation", variation],
        ["variants", effects],
      ].map(([type, names]) => ({
        content: "Agent · " + names[language],
        callback: () => {
          if (session === context && !busy) reply(type, { session, node: String(node.id) })
        },
      }))
    }
    // Send only the selected ID. Editable values come from the saved studio graph.
    function selection(type) {
      const nodes = Object.values(app.canvas?.selected_nodes || {})
      reply(type, { session: context, node: nodes.length === 1 ? String(nodes[0].id) : null })
    }
    const reflect = () => requestAnimationFrame(() => selection("selection"))
    window.addEventListener("pointerup", reflect, true)
    window.addEventListener("keyup", reflect, true)
    window.addEventListener("keydown", (event) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector("dialog[open], [role=dialog]")
      )
        reply("escape")
    })
    // Draw a non-serialized preview only on an unmodified sample's output node.
    let artwork
    const clearArtwork = () => {
      if (!artwork) return
      const { node, draw, original, bitmap } = artwork
      if (node.onDrawForeground === draw) node.onDrawForeground = original
      bitmap.close()
      artwork = undefined
      app.canvas?.setDirty(true, true)
    }
    function decorate(sample, bitmap) {
      const node = app.graph?.getNodeById(7)
      if (
        !node ||
        node.type !== "SaveImage" ||
        !sample?.startsWith("sample-") ||
        context?.id !== sample ||
        context.revision !== 0
      )
        return bitmap.close()
      clearArtwork()
      const original = node.onDrawForeground
      function draw(ctx, ...args) {
        original?.call(this, ctx, ...args)
        if (node.flags?.collapsed || node.imgs?.length || !bitmap.width) return
        const [width, height] = node.size
        const w = width - 20,
          h = height - 80
        if (h < 40 || w < 40) return
        const scale = Math.max(w / bitmap.width, h / bitmap.height)
        ctx.save()
        ctx.beginPath()
        ctx.roundRect(10, 70, w, h, 7)
        ctx.clip()
        ctx.drawImage(
          bitmap,
          (width - bitmap.width * scale) / 2,
          70 + (h - bitmap.height * scale) / 2,
          bitmap.width * scale,
          bitmap.height * scale,
        )
        ctx.fillStyle = "#070b12ba"
        ctx.fillRect(18, height - 41, 76, 24)
        ctx.fillStyle = "#fff"
        ctx.font = "14px sans-serif"
        ctx.textAlign = "center"
        ctx.fillText(previewLabels[language], 56, height - 24, 72)
        ctx.restore()
      }
      artwork = { node, draw, original, bitmap }
      node.onDrawForeground = draw
      app.canvas?.setDirty(true, true)
    }
    const snapshot = async () => (await app.graphToPrompt()).output
    // The editor can retain the previous locale's constructor title after reloading definitions.
    // Translate the rendered label only. Persisted titles must survive locale changes.
    const decorated = new WeakSet()
    function refreshTitles() {
      for (const node of app.graph?.nodes ?? []) {
        if (decorated.has(node) || typeof node.getTitle !== "function") continue
        const original = node.getTitle
        node.getTitle = function (...args) {
          const title = original.apply(this, args)
          return title === this.constructor.title
            ? this.constructor.nodeData?.display_name || title
            : title
        }
        decorated.add(node)
      }
      app.canvas?.setDirty(true, true)
    }
    // The canvas translates default node titles in place when the locale changes.
    // Custom titles and all executable inputs still participate in conflict detection.
    function fingerprint(graph) {
      const entries = Object.entries(graph).map(([id, item]) => {
        const node = app.graph?.getNodeById(Number(id))
        if (!node || item._meta?.title !== node.constructor.title) return [id, item]
        const { title, ...meta } = item._meta ?? {}
        return [id, { ...item, _meta: meta }]
      })
      return key(Object.fromEntries(entries))
    }
    // The queue response is authoritative. Never resubmit a native run through the studio.
    if (api?.queuePrompt) {
      const submit = api.queuePrompt.bind(api)
      api.queuePrompt = async (...args) => {
        const session = context
        const result = await submit(...args)
        if (context === session) clearArtwork()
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
          const current = fingerprint(await snapshot())
          if (!busy && current !== baseline) clearArtwork()
          if (!busy) reply("dirty", { value: current !== baseline })
        } catch {
          reply("dirty", { value: true })
        }
      }, 220)
    })

    // Append parallel effect/output pairs in one canvas edit, preserving existing groups and positions.
    async function appendEffects(graph) {
      if (!previous || !window.LiteGraph?.createNode || !app.graph?.nodes?.length) return false
      if (Object.keys(previous).some((id) => key(previous[id]) !== key(graph[id]))) return false
      const extra = Object.keys(graph).filter((id) => !Object.hasOwn(previous, id))
      if (
        !extra.length ||
        extra.length > 8 ||
        extra.length % 2 ||
        extra.some((id) => !/^\d+$/.test(id) || app.graph.getNodeById(Number(id)))
      )
        return false
      const outputs = extra.filter((id) => ["SaveImage", "PreviewImage"].includes(graph[id].class_type))
      if (outputs.length * 2 !== extra.length) return false
      const added = new Map()
      const pairs = []
      try {
        for (const id of outputs) {
          const effect = graph[id].inputs.images?.[0]
          if (!extra.includes(effect) || outputs.includes(effect) || added.has(effect)) return false
          const links = Object.values(graph[effect].inputs).filter(Array.isArray)
          if (links.length !== 1 || !Object.hasOwn(previous, links[0][0])) return false
          for (const key of [effect, id]) {
            const item = graph[key]
            const node = window.LiteGraph.createNode(item.class_type)
            if (!node) return false
            node.id = Number(key)
            if (item._meta?.title) node.title = item._meta.title
            for (const [field, value] of Object.entries(item.inputs)) {
              if (Array.isArray(value)) continue
              const widget = node.widgets?.find((w) => w.name === field)
              if (!widget || typeof value === "object") return false
              widget.value = value
            }
            added.set(key, node)
          }
          pairs.push([added.get(effect), added.get(id)])
        }
      } catch {
        return false
      }
      const canvasGraph = app.graph
      const x = Math.max(...canvasGraph.nodes.map((n) => n.pos[0] + n.size[0])) + 90
      let y = Math.min(...canvasGraph.nodes.map((n) => n.pos[1]))
      canvasGraph.beforeChange()
      try {
        for (const [effect, output] of pairs) {
          effect.pos = [x, y]
          output.pos = [x + effect.size[0] + 80, y]
          canvasGraph.add(effect)
          canvasGraph.add(output)
          y += Math.max(effect.size[1], output.size[1], 250) + 80
        }
        for (const [id, node] of added) {
          for (const [field, link] of Object.entries(graph[id].inputs)) {
            if (!Array.isArray(link)) continue
            const source = canvasGraph.getNodeById(Number(link[0]))
            const slot = node.inputs.findIndex((i) => i.name === field)
            if (!source || slot < 0 || !source.connect(link[1], node, slot)) throw Error()
          }
        }
        const actual = await snapshot()
        for (const id of extra) {
          if (
            actual[id]?.class_type !== graph[id].class_type ||
            Object.entries(graph[id].inputs).some(
              ([field, value]) => key(actual[id].inputs[field]) !== key(value),
            )
          )
            throw Error()
        }
        refreshTitles()
        requestAnimationFrame(() => fit())
        return true
      } catch {
        for (const node of [...added.values()].reverse())
          if (node.graph === canvasGraph) canvasGraph.remove(node)
        return false
      } finally {
        canvasGraph.afterChange()
      }
    }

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

    let fontThreshold, templateLayout
    function fit(layout = false) {
      const canvas = app.canvas
      const nodes = app.graph?.nodes
      if (!canvas?.ds?.fitToBounds || !nodes?.length) return
      // Small embedded canvases still need their node labels at fit-to-view zoom.
      if (typeof canvas.min_font_size_for_lod === "number") {
        fontThreshold ??= canvas.min_font_size_for_lod
        canvas.min_font_size_for_lod = nodes.length <= 12 ? 0 : fontThreshold
      }
      // Keep the template legible in the smaller embedded viewport.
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
      const width = canvas.canvas.clientWidth
      if (!width) return
      const tier = width < 580 ? 2 : width < 1100 ? 3 : 4
      const positions = () => key(nodes.map((n) => [n.id, ...n.pos]))
      // Only reflow an untouched starter. Keep manual node positioning across resizes.
      if (layout) templateLayout = undefined
      if (
        nodes.length === 7 &&
        ordered.every((node, i) => node?.type === template[i]) &&
        (layout ||
          (templateLayout && tier !== templateLayout.tier && positions() === templateLayout.positions))
      ) {
        const [model, positive, negative, latent, sampler, decode, save] = ordered
        if (layout && context?.id?.startsWith("sample-") && !context.revision) {
          save.setSize([save.size[0], Math.max(278, save.size[1])])
          save.color = "#20506a"
          decode.color = "#324558"
        }
        let x = 0
        const columns =
          tier === 2
            ? [
                [model, positive, negative, latent],
                [sampler, decode, save],
              ]
            : tier === 3
              ? [
                  [model, positive, negative],
                  [sampler, latent],
                  [decode, save],
                ]
              : [[model], [positive, negative, latent], [sampler], [decode, save]]
        positive.color = "#25483d"
        positive.bgcolor = "#1c302c"
        negative.color = "#513344"
        negative.bgcolor = "#32242d"
        sampler.color = "#29476c"
        model.color = "#40365b"
        for (const column of columns) {
          let y = -column.reduce((sum, n) => sum + n.size[1] + 68, 0) / 2
          for (const node of column) {
            node.pos = [x, y]
            y += node.size[1] + 68
          }
          x += Math.max(...column.map((n) => n.size[0])) + 68
        }
        templateLayout = { tier, positions: positions() }
      }
      const left = Math.min(...nodes.map((n) => n.pos[0]))
      const right = Math.max(...nodes.map((n) => n.pos[0] + n.size[0])) + 60
      // The native tool rail occupies screen space even when the graph is zoomed out.
      const x = left - Math.max(160, ((right - left) * 80) / Math.max(1, width - 80))
      const y = Math.min(...nodes.map((n) => n.pos[1])) - 120
      const bottom = Math.max(...nodes.map((n) => n.pos[1] + n.size[1])) + 60
      canvas.ds.fitToBounds([x, y, right - x, bottom - y], {
        zoom: Math.min(0.98, (right - x) / width),
      })
      canvas.setDirty(true, true)
    }

    // Keep the live command registry inside the editor. Expose only safe, searchable labels.
    function commands() {
      const items = app.extensionManager?.command?.commands ?? []
      const result = []
      for (const entry of items) {
        try {
          const id = entry.id
          if (typeof id !== "string" || !/^[a-zA-Z0-9_.:-]{1,140}$/.test(id)) continue
          const label = entry.menubarLabel || entry.label
          result.push({
            id,
            label:
              typeof label === "string" && /^[\p{L}\p{N} ._…()（）-]{1,72}$/u.test(label) ? label : "",
          })
        } catch {
          /* A plugin may not have a label in the current view. */
        }
      }
      return result
    }

    async function control(name, arg) {
      const canvas = app.canvas
      if (name === "focus") {
        const node = app.graph.getNodeById(Number(arg))
        if (!node || String(node.id) !== arg) throw Error()
        canvas.selectNode(node)
        const width = canvas.canvas.clientWidth
        const height = canvas.canvas.clientHeight
        const zoom = Math.min(1.2, (width - 96) / node.size[0], (height - 180) / (node.size[1] + 32))
        if (zoom > 0) canvas.ds.changeScale(zoom)
        canvas.centerOnNode(node)
        // Center the node in the usable area, excluding the native left rail.
        canvas.ds.offset[0] += 28 / canvas.ds.scale
        selection("selection")
      } else if (name === "layout") {
        app.graph.arrange()
        fit()
      } else {
        const id = name === "undo" ? "Comfy.Undo" : name === "redo" ? "Comfy.Redo" : arg
        if (!commands().some((entry) => entry.id === id)) throw Error()
        await app.extensionManager.command.execute(id, {
          errorHandler: () => {
            throw Error()
          },
        })
      }
    }

    let resizeTimer
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => {
        if (context && !busy) fit()
      }, 160)
    })
    window.addEventListener("message", async ({ source, origin, data }) => {
      if (source !== window.parent || !allowed.has(origin) || data?.channel !== channel) return
      const { type, id, graph, session } = data
      if (type === "hello") {
        host = origin
        return reply("ready", { live: true })
      }
      if (host !== origin) return
      if (type === "language" && Object.hasOwn(previewLabels, data.language)) {
        language = data.language
        app.canvas?.setDirty(true, true)
        const settings = app.extensionManager?.setting
        const locale = language === "zh-CN" ? "zh" : language
        // Changing Comfy.Locale reloads the native node definitions. Let the editor
        // finish before it receives another graph, without blocking a manual read.
        localizing = localizing
          .then(async () => {
            if (!settings || settings.get("Comfy.Locale") === locale) return
            const canvas = app.canvas?.canvas
            if (!canvas) return
            const loaded = new Promise((resolve) => {
              const complete = () => {
                clearTimeout(timer)
                canvas.removeEventListener("litegraph:set-graph", complete)
                resolve()
              }
              const timer = setTimeout(complete, 1800)
              canvas.addEventListener("litegraph:set-graph", complete, { once: true })
            })
            await settings.set("Comfy.Locale", locale)
            await loaded
            refreshTitles()
          })
          .catch(() => reply("localeError"))
        return
      }
      if (type === "cover" && data.bitmap instanceof ImageBitmap)
        return decorate(data.sample, data.bitmap)
      if (type === "control") {
        if (busy || !context || context.id !== session?.id || context.revision !== session.revision)
          return reply("controlError", { id })
        if (data.name === "native") return reply("commands", { id, entries: commands() })
        if (!["focus", "undo", "redo", "layout", "execute"].includes(data.name))
          return reply("controlError", { id })
        busy = true
        try {
          await control(data.name, data.arg)
          reply("controlled", { id })
        } catch {
          reply("controlError", { id })
        } finally {
          busy = false
          try {
            reply("dirty", { value: fingerprint(await snapshot()) !== baseline })
          } catch {
            reply("dirty", { value: true })
          }
        }
        return
      }
      if (type === "fit") return fit()
      if (type === "target") return selection("target")
      if (type === "saved" && pendingRead?.id === id) {
        clearArtwork()
        baseline = fingerprint(pendingRead.graph)
        previous = pendingRead.graph
        pendingRead = undefined
        context = session
        return
      }
      if (!["push", "sync", "pull"].includes(type)) return
      if (type !== "pull") await localizing
      if (busy) return reply("error", { id })
      busy = true
      try {
        if (type === "pull") {
          pendingRead = { id, graph: await snapshot() }
          reply("graph", pendingRead)
          return
        }
        if (type === "sync" && baseline !== undefined && fingerprint(await snapshot()) !== baseline)
          return reply("conflict", { id })
        clearArtwork()
        if (
          type === "push" ||
          context?.id !== session?.id ||
          (!patch(graph) && !(await appendEffects(graph)))
        ) {
          await app.loadApiJson(structuredClone(graph), "agent-workflow.json")
          refreshTitles()
          requestAnimationFrame(() => requestAnimationFrame(() => fit(true)))
        }
        previous = graph
        context = session
        baseline = fingerprint(await snapshot())
        reply("loaded", { id })
      } catch {
        reply("error", { id })
      } finally {
        busy = false
      }
    })
  },
})
