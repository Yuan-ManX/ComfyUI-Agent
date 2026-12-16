import { useEffect, useRef, useState } from "react"
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ExternalLink,
  RefreshCw,
  Play,
  History,
  Check,
  LoaderCircle,
} from "lucide-react"
import type { Graph, Session } from "../../shared/types"
import { errorText } from "./api"

const channel = "comfy-agent-v1"
type Transfer = { graph: Graph; id: string; type: "push" | "pull" | "sync"; model: Session }
export function Native({
  managed,
  url,
  model,
  locked,
  notify,
  save,
  changed,
  dirty,
  run,
  versions,
  queued,
  preview,
}: {
  managed: boolean
  url: string
  model: Session
  locked: boolean
  notify: (s: string) => void
  save: (g: Graph, label: string) => Promise<void>
  changed: (value: boolean) => void
  dirty: boolean
  run: () => void
  versions: () => void
  queued: (job: string, session: Pick<Session, "id" | "revision">) => void
  preview?: Graph
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [live, setLive] = useState(false)
  const [request, wait] = useState<Transfer>()
  const [version, reload] = useState(0)
  const [failed, setFailed] = useState(false)
  const [synced, mark] = useState<Graph>()
  const origin = new URL(url).origin
  const graph = preview ?? model.graph

  function post(type: string, id?: string, source = model, target = graph) {
    const context = { id: source.id, revision: source.revision }
    frame.current?.contentWindow?.postMessage(
      {
        channel,
        type,
        id,
        session: managed ? context : undefined,
        graph: type === "push" || type === "sync" ? target : undefined,
      },
      origin,
    )
  }
  function transfer(type: Transfer["type"]) {
    if (type === "push" && !window.confirm("将用工作台版本替换原生画布，放弃画布上未保存的修改？"))
      return
    const id = crypto.randomUUID()
    wait({ id, type, model, graph })
  }
  useEffect(() => {
    if (ready) return
    const timer = setInterval(() => post("hello"), 900)
    const timeout = setTimeout(() => setFailed(true), 30000)
    return () => {
      clearInterval(timer)
      clearTimeout(timeout)
    }
  }, [ready, url, version])
  useEffect(() => {
    if (!request) return
    post(request.type, request.id, request.model, request.graph)
    const timer = setTimeout(() => {
      wait(undefined)
      setFailed(true)
      notify("原生画布响应超时，可重新加载或切换到工作流")
    }, 30000)
    return () => clearTimeout(timer)
  }, [request])
  useEffect(() => {
    if (managed && live && ready && !request && !dirty && !failed && graph !== synced) transfer("sync")
  }, [managed, live, ready, graph, synced, request, dirty, failed])
  useEffect(() => {
    function receive(e: MessageEvent) {
      const d = e.data
      if (e.source !== frame.current?.contentWindow || e.origin !== origin || d?.channel !== channel)
        return
      if (d.type === "ready") {
        setReady(true)
        setFailed(false)
        setLive(d.live === true)
        return
      }
      if (d.type === "queued" && managed && d.session) return queued(d.job, d.session)
      if (d.type === "dirty" && !request) return changed(!!d.value)
      if (!request || d.id !== request.id) return
      wait(undefined)
      if (d.type === "conflict") {
        changed(true)
        return notify("原生画布有未保存的修改，请选择保留的版本")
      }
      if (d.type === "loaded" && request.type !== "pull") {
        mark(request.graph)
        changed(false)
        setFailed(false)
        if (request.type === "push") notify("已发送到原生画布")
        return
      }
      if (
        d.type === "graph" &&
        request.type === "pull" &&
        model === request.model &&
        !locked &&
        d.graph &&
        Object.keys(d.graph).length
      ) {
        void save(d.graph, "原生 ComfyUI 工作流")
          .then(() => {
            post("saved", d.id)
            changed(false)
            setFailed(false)
          })
          .catch((error) => notify(errorText(error)))
        return
      }
      setFailed(true)
      notify("同步失败，请检查节点和工作流内容")
    }
    window.addEventListener("message", receive)
    return () => window.removeEventListener("message", receive)
  })
  const transferring = locked || !!request || !ready
  return (
    <section className="native">
      <div className="canvas-bar">
        <button disabled={transferring} onClick={() => transfer("pull")}>
          <ArrowDownToLine size={15} />
          读取到 Agent
        </button>
        <button disabled={transferring} onClick={() => transfer("push")}>
          <ArrowUpFromLine size={15} />
          发送到原生画布
        </button>
        <button onClick={versions}>
          <History size={15} />
          版本
        </button>
        <div className="spacer" />
        <small className="native-state">
          {request || !ready ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />}
          {failed
            ? "同步中断"
            : dirty
              ? "画布已修改"
              : !ready
                ? "加载中"
                : request || preview
                  ? "同步中"
                  : synced === graph
                    ? "已同步"
                    : "手动同步"}
        </small>
        <button
          aria-label="重新加载原生画布"
          onClick={() => {
            if (confirm("重新加载可能丢失未保存的原生修改，继续吗？")) {
              setReady(false)
              setFailed(false)
              changed(false)
              mark(undefined)
              wait(undefined)
              reload(version + 1)
            }
          }}
        >
          <RefreshCw size={15} />
        </button>
        <a href={url} target="_blank" rel="noreferrer" aria-label="独立打开 ComfyUI">
          <ExternalLink size={16} />
        </a>
        <button className="primary" disabled={locked || dirty || !!request} onClick={run}>
          <Play size={14} />
          运行工作流
        </button>
      </div>
      {(failed || dirty || (!managed && !ready)) && (
        <div className="notice">
          {dirty
            ? "画布有修改。读取到 Agent 可保存为新版本，发送到原生画布可恢复工作台版本。"
            : failed
              ? "原生画布未能同步。请重载或切换到「工作流」继续编辑。"
              : "等待外部引擎的 agent_bridge 扩展，请确认扩展已加载。"}
        </div>
      )}
      <iframe
        ref={frame}
        key={version}
        title="ComfyUI"
        src={url}
        onLoad={() => {
          setReady(false)
          mark(undefined)
          post("hello")
        }}
        allow="fullscreen; clipboard-write"
      />
    </section>
  )
}
