import { useEffect, useRef, useState } from "react"
import { ArrowDownToLine, ArrowUpFromLine, ExternalLink, RefreshCw } from "lucide-react"
import type { Graph, Session } from "../../shared/types"
import { errorText } from "./api"

const channel = "comfy-agent-v1"
export function Native({
  visible,
  url,
  model,
  locked,
  notify,
  save,
}: {
  visible: boolean
  url?: string
  model: Session
  locked: boolean
  notify: (s: string) => void
  save: (g: Graph, label: string) => Promise<void>
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [request, wait] = useState<{ id: string; type: string; model: Session }>()
  const [version, reload] = useState(0)
  const origin = url && new URL(url).origin
  function send(type: string, id?: string) {
    if (origin)
      frame.current?.contentWindow?.postMessage(
        { channel, type, id, graph: type === "push" ? model.graph : undefined },
        origin,
      )
  }
  function transfer(type: string) {
    if (type === "push" && !window.confirm("用当前工作流加载原生画布？请先保存原生画布中未保存的修改。"))
      return
    const id = crypto.randomUUID()
    wait({ id, type, model })
    send(type, id)
  }
  useEffect(() => {
    if (!visible || !origin || ready) return
    const timer = setInterval(() => send("hello"), 1200)
    return () => clearInterval(timer)
  }, [visible, origin, ready])
  useEffect(() => {
    if (!request) return
    const timer = setTimeout(() => {
      wait(undefined)
      notify("原生画布响应超时")
    }, 30000)
    return () => clearTimeout(timer)
  }, [request])
  useEffect(() => {
    function receive(e: MessageEvent) {
      const data = e.data
      if (e.source !== frame.current?.contentWindow || e.origin !== origin || data?.channel !== channel)
        return
      if (data.type === "ready") return setReady(true)
      if (!request || data.id !== request.id) return
      wait(undefined)
      if (!visible || model !== request.model || locked) return notify("工作区已变化，请重新同步")
      if (data.type === "loaded" && request.type === "push") return notify("已发送到原生画布")
      if (
        data.type === "graph" &&
        request.type === "pull" &&
        data.graph &&
        Object.keys(data.graph).length
      ) {
        void save(data.graph, "原生 ComfyUI 工作流").catch((e) => notify(errorText(e)))
      } else notify("同步失败，请检查节点和工作流内容")
    }
    window.addEventListener("message", receive)
    return () => window.removeEventListener("message", receive)
  })
  return (
    <section hidden={!visible} className="native">
      <div className="canvas-bar">
        <button disabled={!ready || locked || !!request} onClick={() => transfer("push")}>
          <ArrowUpFromLine size={15} />
          发送到原生画布
        </button>
        <button disabled={!ready || locked || !!request} onClick={() => transfer("pull")}>
          <ArrowDownToLine size={15} />
          读取到 Agent
        </button>
        <div className="spacer" />
        <button
          aria-label="重新加载原生画布"
          onClick={() => {
            if (confirm("重新加载可能丢失未保存的原生修改，继续吗？")) {
              setReady(false)
              reload(version + 1)
            }
          }}
        >
          <RefreshCw size={15} />
        </button>
        <a href={url} target="_blank" rel="noreferrer" aria-label="独立打开 ComfyUI">
          <ExternalLink size={16} />
        </a>
      </div>
      {!ready && (
        <div className="notice">
          等待连接。请启动 ComfyUI，将 comfyui/agent_bridge 放入 custom_nodes 后重启以启用双向同步。
        </div>
      )}
      {url && (
        <iframe
          ref={frame}
          key={url + version}
          title="ComfyUI"
          src={url}
          onLoad={() => {
            setReady(false)
            send("hello")
          }}
          allow="fullscreen; clipboard-write"
        />
      )}
    </section>
  )
}
