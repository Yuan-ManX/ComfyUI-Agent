import { app } from "../../scripts/app.js"
const allowed = new Set(["http://localhost:4000", "http://127.0.0.1:4000"])
app.registerExtension({
  name: "ComfyUI.AgentBridge",
  setup() {
    if (window.parent === window) return
    let busy = false
    window.addEventListener("message", async ({ source, origin, data }) => {
      if (source !== window.parent || !allowed.has(origin) || data?.channel !== "comfy-agent-v1") return
      const respond = (type, graph) =>
        source.postMessage({ channel: data.channel, id: data.id, type, graph }, origin)
      if (data.type === "hello") return respond("ready")
      if (!["push", "pull"].includes(data.type)) return
      if (busy) return respond("error")
      busy = true
      try {
        if (data.type === "push") {
          await app.loadApiJson(data.graph, "agent-workflow.json")
          respond("loaded")
        } else respond("graph", (await app.graphToPrompt()).output)
      } catch {
        respond("error")
      } finally {
        busy = false
      }
    })
  },
})
