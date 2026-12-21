import { tr, useLanguage } from "./i18n.ts"
import type { CanvasHandle, NativeEntry } from "../../shared/controls"
import { useImperativeHandle, type Ref, useEffect, useRef, useState } from "react"
import {
  Scan,
  Command,
  ZoomIn,
  CircleAlert,
  MousePointer2,
  ArrowDownToLine,
  ArrowUpFromLine,
  RefreshCw,
  Play,
  History,
  Check,
  LoaderCircle,
} from "lucide-react"
import type { Graph, Session } from "../../shared/types"
import type { Idea } from "./ideas"
import { errorText } from "./api"

const channel = "comfy-agent-v1"
type Transfer = { graph: Graph; id: string; type: "push" | "pull" | "sync"; model: Session }
export function Native({
  controlRef,
  onCommands,
  cover,
  commands,
  exitFocus,
  selected,
  model,
  nodeSelected,
  editNode,
  branch,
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
  controlRef: Ref<CanvasHandle>
  cover?: Idea
  selected: string
  commands: () => void
  exitFocus: () => void
  onCommands: (entries: NativeEntry[], query: string) => void
  model: Session
  nodeSelected: (id: string) => void
  editNode: (id: string) => void
  branch: (id: string) => void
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
  const origin = "http://" + location.hostname + ":7100"
  const url = origin + "/canvas/"
  const graph = preview ?? model.graph
  const language = useLanguage()
  useEffect(() => {
    if (ready && !dirty && !locked && !request)
      frame.current?.contentWindow?.postMessage({ channel, type: "language", language }, origin)
  }, [ready, language, origin, dirty, locked, request])

  // The embedded canvas only gets a bitmap of a bundled sample, never a user asset.
  useEffect(() => {
    if (!cover || !ready || dirty || synced !== graph || request) return
    let cancelled = false
    const image = new Image()
    const tile = cover.tile
    image.src =
      tile === undefined ? "/" + cover.id + ".webp" : tile < 4 ? "/gallery.webp" : "/gallery2.webp"
    void image
      .decode()
      .then(async () => {
        if (cancelled) return
        const bitmap =
          tile === undefined
            ? await createImageBitmap(image, { resizeWidth: 640 })
            : await createImageBitmap(
                image,
                (tile % 2) * 768 + 4,
                Math.floor((tile % 4) / 2) * 512 + 4,
                760,
                504,
              )
        const target = frame.current?.contentWindow
        if (!target || cancelled) return bitmap.close()
        target.postMessage({ channel, type: "cover", bitmap, sample: model.id }, origin, [bitmap])
      })
      .catch(() => {
        /* Sample artwork is optional. */
      })
    return () => {
      cancelled = true
    }
  }, [cover, ready, dirty, synced, graph, request, origin, model.id])

  function post(type: string, id?: string, source = model, target = graph) {
    const context = { id: source.id, revision: source.revision }
    frame.current?.contentWindow?.postMessage(
      {
        channel,
        type,
        id,
        session: context,
        graph: type === "push" || type === "sync" ? target : undefined,
      },
      origin,
    )
  }
  function transfer(type: Transfer["type"]) {
    if (type === "push" && !window.confirm(tr("将用工作台版本替换原生画布，放弃画布上未保存的修改？")))
      return
    const id = crypto.randomUUID()
    wait({ id, type, model, graph })
  }
  const control = useRef<{ id: string; query: string; timer: number } | undefined>(undefined)
  useEffect(() => () => clearTimeout(control.current?.timer), [])
  const controls: CanvasHandle = {
    control({ name, arg }) {
      if (!ready || !live || request || locked || control.current)
        return notify(tr("请等待原生画布就绪"))
      if (name === "save") return transfer("pull")
      if (name === "push") return transfer("push")
      if (name === "fit") return post("fit")
      if (graph !== synced || failed) return notify(tr("请先同步原生画布"))
      const id = crypto.randomUUID()
      control.current = {
        id,
        query: arg ?? "",
        timer: window.setTimeout(() => {
          control.current = undefined
          notify(tr("原生命令响应超时"))
        }, 15000),
      }
      frame.current?.contentWindow?.postMessage(
        { channel, type: "control", id, name, arg, session: { id: model.id, revision: model.revision } },
        origin,
      )
    },
  }
  useImperativeHandle(controlRef, () => controls)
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
      notify(tr("原生画布响应超时，可重新加载或切换到工作流"))
    }, 30000)
    return () => clearTimeout(timer)
  }, [request])
  useEffect(() => {
    if (live && ready && !request && !dirty && !failed && graph !== synced) transfer("sync")
  }, [live, ready, graph, synced, request, dirty, failed])
  useEffect(() => {
    function receive(e: MessageEvent) {
      const d = e.data
      if (e.source !== frame.current?.contentWindow || e.origin !== origin || d?.channel !== channel)
        return
      if (
        control.current &&
        d.id === control.current.id &&
        ["commands", "controlled", "controlError"].includes(d.type)
      ) {
        const { timer, query } = control.current
        clearTimeout(timer)
        control.current = undefined
        if (d.type === "commands" && Array.isArray(d.entries))
          onCommands(
            d.entries.filter(
              (entry: NativeEntry) => typeof entry?.id === "string" && typeof entry.label === "string",
            ),
            query,
          )
        if (d.type === "controlError") notify(tr("当前画布不支持此操作或正在同步"))
        return
      }
      if (d.type === "escape") return exitFocus()
      if (d.type === "localeError") return notify(tr("画布语言切换失败"))
      if (d.type === "ready") {
        setReady(true)
        setFailed(false)
        setLive(d.live === true)
        return
      }
      if (d.type === "selection" || d.type === "target" || d.type === "branch") {
        if (request || locked || d.session?.id !== model.id || d.session.revision !== model.revision)
          return
        const id = String(d.node ?? "")
        if (d.type === "selection") return nodeSelected(id)
        if (!Object.hasOwn(model.graph, id)) return notify(tr("请在画布中选中一个节点"))
        if (d.type === "branch") {
          if (failed || synced !== graph) return notify(tr("请先同步原生画布"))
          return branch(id)
        }
        return editNode(id)
      }
      if (d.type === "queued" && d.session) return queued(d.job, d.session)
      if (d.type === "dirty" && !request) return changed(!!d.value)
      if (!request || d.id !== request.id) return
      wait(undefined)
      if (d.type === "conflict") {
        changed(true)
        return notify(tr("原生画布有未保存的修改，请选择保留的版本"))
      }
      if (d.type === "loaded" && request.type !== "pull") {
        mark(request.graph)
        changed(false)
        setFailed(false)
        if (request.type === "push") notify(tr("已发送到原生画布"))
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
        void save(d.graph, tr("原生 ComfyUI 工作流"))
          .then(() => {
            post("saved", d.id)
            changed(false)
            setFailed(false)
          })
          .catch((error) => notify(errorText(error)))
        return
      }
      setFailed(true)
      notify(tr("同步失败，请检查节点和工作流内容"))
    }
    window.addEventListener("message", receive)
    return () => window.removeEventListener("message", receive)
  })
  const transferring = locked || !!request || !ready
  return (
    <section className="native">
      <div className="canvas-bar">
        <button
          disabled={transferring || dirty || !live}
          onClick={() => post("target")}
          title={tr("将选中节点交给 Agent")}
          aria-label={tr("交给 Agent 修改")}
          className="target-node"
        >
          <MousePointer2 size={15} />
          <span>{tr("交给 Agent")}</span>
        </button>
        {selected && (
          <button
            className="zoom-node"
            aria-label={tr("放大选中节点")}
            title={tr("放大选中节点")}
            disabled={transferring}
            onClick={() => controls.control({ name: "focus", arg: selected })}
          >
            <ZoomIn size={16} />
          </button>
        )}
        <button
          title={tr("原生命令")}
          aria-label={tr("原生命令")}
          disabled={transferring || dirty || !live}
          onClick={commands}
        >
          <Command size={16} />
          <span>{tr("命令")}</span>
        </button>
        <span className="divider" />
        <button
          aria-label={tr("读取到 Agent")}
          title={tr("读取到 Agent")}
          disabled={transferring}
          onClick={() => transfer("pull")}
        >
          <ArrowDownToLine size={15} />
          <span>{tr("读取")}</span>
        </button>
        <button
          aria-label={tr("发送到原生画布")}
          title={tr("发送到原生画布")}
          disabled={transferring}
          onClick={() => transfer("push")}
        >
          <ArrowUpFromLine size={15} />
          <span>{tr("发送")}</span>
        </button>
        <button aria-label={tr("版本")} title={tr("版本")} onClick={versions}>
          <History size={15} />
          <span>{tr("版本")}</span>
        </button>
        <div className="spacer" />
        <small className="native-state" role="status" data-warning={failed || dirty}>
          {failed || dirty ? (
            <CircleAlert size={14} />
          ) : request || !ready ? (
            <LoaderCircle size={14} className="spin" />
          ) : (
            <Check size={14} />
          )}
          {failed
            ? tr("同步中断")
            : dirty
              ? tr("画布已修改")
              : !ready
                ? tr("加载中")
                : request || preview
                  ? tr("同步中")
                  : synced === graph
                    ? tr("已同步")
                    : tr("手动同步")}
        </small>
        <button
          className="fit-native"
          disabled={transferring}
          aria-label={tr("适应原生画布")}
          title={tr("适应画布")}
          onClick={() => post("fit")}
        >
          <Scan size={16} />
        </button>
        <button
          aria-label={tr("重新加载原生画布")}
          title={tr("重新加载原生画布")}
          onClick={() => {
            if (confirm(tr("重新加载可能丢失未保存的原生修改，继续吗？"))) {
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
        <button
          className="primary"
          aria-label={tr("运行工作流")}
          title={tr("运行工作流")}
          disabled={transferring || dirty || failed || (live && synced !== graph)}
          onClick={run}
        >
          <Play size={14} />
          <span>{tr("运行工作流")}</span>
        </button>
      </div>
      {(failed || dirty) && (
        <div className="notice">
          {dirty
            ? tr("画布有修改。读取到 Agent 可保存为新版本，发送到原生画布可恢复工作台版本。")
            : tr("原生画布未能同步。请重载或切换到「工作流」继续编辑。")}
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
