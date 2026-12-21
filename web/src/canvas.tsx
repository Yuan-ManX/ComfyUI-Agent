import { fitsWorkflow } from "../../shared/graph"
import { tr, validationIssue } from "./i18n.ts"
import type { CanvasHandle } from "../../shared/controls"
import { useImperativeHandle, type Ref, useEffect, useMemo, useState, useRef } from "react"
import {
  ReactFlow,
  applyNodeChanges,
  type ReactFlowInstance,
  Background,
  Panel,
  useReactFlow,
  useViewport,
  MiniMap,
  BaseEdge,
  type EdgeProps,
  type Edge,
  type Node,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import {
  Maximize,
  Minus,
  Map as MapIcon,
  LayoutDashboard,
  Undo2,
  Redo2,
  Plus,
  SlidersHorizontal,
  Code2,
  Download,
  History,
  Play,
  Save,
  ScanSearch,
  Workflow,
  X,
} from "lucide-react"
import { type Graph, type Session, type Version } from "../../shared/types"
import { api, download, errorText } from "./api"
import { NodeEditor, type Definition } from "./node-editor"
import { layout } from "./layout"
import { nodeTitle, nodeTypes, type Preview } from "./graph-node"
function ViewControls() {
  const { zoom } = useViewport()
  const api = useReactFlow()
  const [map, show] = useState(true)
  return (
    <>
      {map && <MiniMap pannable zoomable nodeColor="#787f8d" maskColor="#0c0d10b8" />}
      <Panel position="bottom-left" className="zoom-bar">
        <button
          aria-label={tr("缩小")}
          title={tr("缩小")}
          onClick={() => void api.zoomOut({ duration: 160 })}
        >
          <Minus />
        </button>
        <button
          aria-label={tr("重置缩放")}
          title={tr("重置缩放")}
          onClick={() => void api.zoomTo(1, { duration: 180 })}
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          aria-label={tr("放大")}
          title={tr("放大")}
          onClick={() => void api.zoomIn({ duration: 160 })}
        >
          <Plus />
        </button>
        <span className="divider" />
        <button
          aria-label={tr("适应画布")}
          title={tr("适应画布")}
          onClick={() => void api.fitView({ padding: 0.12, duration: 200 })}
        >
          <Maximize />
        </button>
        <button
          className="map-switch"
          aria-label={tr("小地图")}
          title={tr("小地图")}
          aria-pressed={map}
          onClick={() => show(!map)}
        >
          <MapIcon />
        </button>
      </Panel>
    </>
  )
}
const edgeTypes = {
  bridge: ({ sourceX: x, sourceY: y, targetX: u, targetY: v, style }: EdgeProps) => (
    <BaseEdge
      style={style}
      path={`M${x} ${y} C${x + 70} ${y} ${x + 5} -22 ${x + 90} -22 H${u - 90} C${u - 10} -22 ${u - 70} ${v} ${u} ${v}`}
    />
  ),
}
export default function Canvas({
  controlRef,
  chat,
  selectedNode,
  editNode,
  nodeSelected,
  preview,
  onDirty,
  importGraph,
  locked,
  save,
  notify,
  run,
  online,
  models,
}: {
  controlRef: Ref<CanvasHandle>
  chat: Session
  selectedNode?: string
  editNode: (id: string) => void
  nodeSelected: (id: string) => void
  preview?: Preview
  onDirty: (v: boolean) => void
  importGraph: () => void
  locked: boolean
  save: (g: Graph, label: string) => Promise<void>
  notify: (s: string) => void
  run: () => void
  online: boolean
  models: string[]
}) {
  const positionKey = "layout:" + chat.id
  const [compact, setCompact] = useState(false)
  const manuallyPlaced = useRef(false)
  const [layoutState, updateLayout] = useState<Node[]>(() => {
    try {
      const positions = JSON.parse(sessionStorage.getItem(positionKey) || "{}")
      manuallyPlaced.current = Object.keys(positions).length > 0
      return layout(chat.graph).nodes.map((n) => {
        const pos = positions[n.id]
        return Number.isFinite(pos?.x) && Number.isFinite(pos?.y) ? { ...n, position: pos } : n
      })
    } catch {
      return []
    }
  })
  function remember(removed = false) {
    manuallyPlaced.current = !removed
    try {
      if (removed) sessionStorage.removeItem(positionKey)
      else
        sessionStorage.setItem(
          positionKey,
          JSON.stringify(
            Object.fromEntries((viewport.current?.getNodes() || []).map((n) => [n.id, n.position])),
          ),
        )
    } catch {
      notify(tr("当前标签页无法保存节点布局"))
    }
  }
  const viewport = useRef<ReactFlowInstance | null>(null)
  const [ready, mount] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => mount(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  const [graph, setGraph] = useState(chat.graph)
  const [editing, inspect] = useState(false)
  const [adding, add] = useState(false)
  const [defs, setDefs] = useState(new Map<string, Definition>())
  const undo = useRef<Graph[]>([]),
    redo = useRef<Graph[]>([])
  function change(g: Graph) {
    undo.current = [...undo.current.slice(-39), graph]
    redo.current = []
    if (
      Object.keys(g).length !== Object.keys(graph).length ||
      Object.keys(g).some((id) => !Object.hasOwn(graph, id))
    ) {
      updateLayout(layout(g, undefined, undefined, compact).nodes)
    }
    setGraph(g)
    setIssues("")
  }
  function travel(back: boolean) {
    const next = (back ? undo : redo).current.pop()
    if (!next) return
    ;(back ? redo : undo).current.push(graph)
    if (Object.keys(next).length !== Object.keys(graph).length)
      updateLayout(layout(next, undefined, undefined, compact).nodes)
    setGraph(next)
    setIssues("")
    if (!Object.hasOwn(next, selected)) select(Object.keys(next)[0])
  }
  const [raw, setRaw] = useState("")
  const [selected, select] = useState(
    selectedNode ||
      Object.keys(graph).find((id) => graph[id].class_type === "CheckpointLoaderSimple") ||
      Object.keys(graph)[0],
  )
  const [versions, setVersions] = useState<Version[]>([])
  const [tab, set] = useState("画布")
  const [issues, setIssues] = useState("")
  const [label, setLabel] = useState("编辑工作流")
  const [saving, busy] = useState(false)
  const json = (g: Graph) => JSON.stringify(g, null, 2)
  const draft = tab === "JSON" ? raw : json(graph)
  const dirty = draft !== json(chat.graph)
  useEffect(() => onDirty(dirty || saving), [dirty, saving, onDirty])
  const flow = useMemo(
    () => layout(graph, dirty ? undefined : preview, defs, compact),
    [graph, preview?.job, preview?.cover, dirty, defs, compact],
  )
  // The canvas and inspector share in-flight requests for this workflow.
  const loadDefinition = useMemo(() => {
    const cache = new Map<string, Promise<Definition>>()
    return (type: string) => {
      const existing = cache.get(type)
      if (existing) return existing
      const request = api<Definition>("/nodes?name=" + encodeURIComponent(type)).catch((error) => {
        cache.delete(type)
        throw error
      })
      cache.set(type, request)
      return request
    }
  }, [online])
  const types = new Set<string>()
  for (const node of Object.values(graph)) {
    types.add(node.class_type)
    if (types.size === 50) break
  }
  if (editing && graph[selected]) types.add(graph[selected].class_type)
  useEffect(() => {
    if (!online) {
      setDefs(new Map())
      return
    }
    let live = true
    const next = new Map<string, Definition>()
    Promise.all(
      [...types].map(async (type) => {
        const def = await loadDefinition(type).catch(() => undefined)
        if (def) next.set(type, def)
      }),
    ).then(() => {
      if (live) setDefs(next)
    })
    return () => {
      live = false
    }
  }, [online, JSON.stringify([...types]), loadDefinition])
  useEffect(() => {
    const el = document.querySelector(".canvas-pane .flow")
    if (!el) return
    let timer = 0
    const observer = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return
      const narrow = el.clientWidth < el.clientHeight * 0.94
      if (!manuallyPlaced.current && narrow !== compact) {
        setCompact(narrow)
        updateLayout([])
      }
      clearTimeout(timer)
      timer = window.setTimeout(() => void viewport.current?.fitView({ padding: 0.12 }), 90)
    })
    observer.observe(el)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [tab, compact])

  const nodes = useMemo(() => {
    const previous = new Map(layoutState.map((n) => [n.id, n]))
    return flow.nodes.map((n) => {
      const state = previous.get(n.id)
      return {
        ...n,
        position: state?.position ?? n.position,
        measured: state?.measured,
        selected: n.id === selected,
      }
    })
  }, [flow, layoutState, selected])
  useEffect(() => {
    if (chat.revision)
      api<Version[]>("/sessions/" + chat.id + "/versions")
        .then(setVersions)
        .catch((e) => notify(errorText(e)))
  }, [chat.id, chat.revision])
  function changeTab(name: string) {
    try {
      if (tab === name) return
      if (tab === "JSON") {
        const g = JSON.parse(raw) as Graph
        if (
          !g ||
          !fitsWorkflow(g) ||
          typeof g !== "object" ||
          Array.isArray(g) ||
          !Object.values(g).every(
            (n) =>
              n &&
              typeof n.class_type === "string" &&
              n.inputs &&
              typeof n.inputs === "object" &&
              !Array.isArray(n.inputs) &&
              (n._meta?.title === undefined || typeof n._meta.title === "string"),
          )
        )
          throw Error()
        if (json(g) !== json(graph)) change(g)
        if (!Object.hasOwn(g, selected)) select(Object.keys(g)[0])
      } else if (name === "JSON") setRaw(json(graph))
      set(name)
    } catch {
      setIssues(tr("请检查 JSON 结构，节点需要 class_type 与 inputs"))
    }
  }
  async function validate() {
    try {
      const result = await api<{ issues: string[]; online: boolean }>(
        "/validate",
        "POST",
        JSON.parse(draft),
      )
      setIssues(
        (result.online ? tr("内置引擎校验") : tr("工作流结构校验")) +
          " · " +
          (result.issues.map(validationIssue).join(" / ") || tr("通过")),
      )
    } catch (e) {
      setIssues(errorText(e))
    }
  }
  async function persist() {
    busy(true)
    try {
      await save(JSON.parse(draft), label)
      onDirty(false)
    } catch (e) {
      setIssues(errorText(e))
    } finally {
      busy(false)
    }
  }
  function arrange() {
    updateLayout(flow.nodes)
    remember(true)
    requestAnimationFrame(() => void viewport.current?.fitView({ padding: 0.12 }))
  }
  function focus(id: string) {
    if (!Object.hasOwn(graph, id)) return notify(tr("当前画布没有这个节点"))
    select(id)
    nodeSelected(id)
    void viewport.current?.fitView({ nodes: [{ id }], maxZoom: 1.25, duration: 250 })
  }
  useImperativeHandle(controlRef, () => ({
    control({ name, arg }) {
      if (locked || saving) return notify(tr("请等待画布就绪"))
      if (name === "save") return void persist()
      if (tab !== "画布") return notify(tr("请先返回画布视图"))
      if (name === "focus" && arg) return focus(arg)
      if (name === "fit") return void viewport.current?.fitView({ padding: 0.12, duration: 200 })
      if (name === "layout") return arrange()
      if (name === "undo" || name === "redo") return travel(name === "undo")
      notify(tr("请先切换到原生画布"))
    },
  }))
  return (
    <section className="canvas-pane" aria-label={tr("工作流编辑器")} inert={locked || saving}>
      <div className="canvas-bar">
        {[
          ["画布", Workflow],
          ["JSON", Code2],
          ["版本", History],
        ].map(([name, Icon]) => (
          <button
            key={tr(String(name))}
            className={tab === name ? "selected" : ""}
            aria-pressed={tab === name}
            onClick={() => changeTab(String(name))}
          >
            <Icon size={16} />
            {tr(String(name))}
          </button>
        ))}
        <div className="spacer" />
        <button onClick={importGraph} title={tr("导入工作流")} aria-label={tr("导入 JSON")}>
          <Plus size={16} />
          {tr("导入")}
        </button>
        <button
          title={tr("导出当前草稿")}
          onClick={() => {
            try {
              download(chat.title, JSON.parse(draft))
            } catch {
              setIssues(tr("请检查 JSON 格式"))
            }
          }}
        >
          <Download size={16} />
          {tr("导出")}
        </button>
        <button onClick={validate}>
          <ScanSearch size={16} />
          {tr("校验")}
        </button>
        {dirty ? (
          <>
            <button className="primary" disabled={saving} onClick={persist}>
              <Save size={16} />
              {tr("保存版本")}
            </button>
            <button
              data-discard
              title={tr("放弃修改")}
              aria-label={tr("放弃修改")}
              onClick={() => {
                change(chat.graph)
                select(Object.keys(chat.graph)[0])
                inspect(false)
                set("画布")
                setLabel(tr("编辑工作流"))
              }}
            >
              <X size={16} />
            </button>
          </>
        ) : (
          <button className="primary" onClick={run}>
            <Play size={15} fill="currentColor" />
            {tr("运行工作流")}
          </button>
        )}
      </div>
      {tab === "画布" && (
        <div className="graph-nav">
          <div className="tool-group">
            <button
              disabled={!undo.current.length}
              aria-label={tr("撤销")}
              title={tr("撤销")}
              onClick={() => travel(true)}
            >
              <Undo2 size={15} />
            </button>
            <button
              disabled={!redo.current.length}
              aria-label={tr("重做")}
              title={tr("重做")}
              onClick={() => travel(false)}
            >
              <Redo2 size={15} />
            </button>
            <i className="divider" />
            <select
              value={selected || ""}
              aria-label={tr("定位节点")}
              onChange={(e) => focus(e.currentTarget.value)}
            >
              {Object.entries(graph).map(([id, n]) => (
                <option key={id} value={id}>
                  #{id} · {nodeTitle(n)}
                </option>
              ))}
            </select>
            <button onClick={arrange}>
              <LayoutDashboard size={14} />
              {tr("整理布局")}
            </button>
          </div>
          <div className="tool-group">
            <button
              onClick={() => {
                add(true)
                inspect(true)
              }}
            >
              <Plus size={14} />
              {tr("添加节点")}
            </button>
            <button
              aria-label={tr("节点参数")}
              title={tr("节点参数")}
              onClick={() => {
                add(false)
                inspect(!editing)
              }}
            >
              <SlidersHorizontal size={15} />
            </button>
          </div>
        </div>
      )}
      {issues && (
        <div className="notice">
          <span>{issues}</span>
          <button onClick={() => setIssues("")}>
            <X size={15} />
          </button>
        </div>
      )}
      {tab === "版本" ? (
        <div className="versions">
          {!versions.length && <p>{tr("保存工作流后即可查看历史版本。")}</p>}
          {versions.map((v) => (
            <button
              key={v.revision}
              onClick={async () => {
                try {
                  const g = await api<Graph>("/sessions/" + chat.id + "/versions/" + v.revision)
                  setLabel(tr("恢复 v") + v.revision)
                  if (json(g) !== json(graph)) change(g)
                  select(Object.keys(g)[0])
                  set("画布")
                  setIssues(tr("正在预览 v") + v.revision + tr("。保存为新版本后生效。"))
                } catch (e) {
                  setIssues(errorText(e))
                }
              }}
            >
              <b>v{v.revision}</b>
              <span className="cut">{tr(v.label)}</span>
              <small>{new Date(v.created).toLocaleString(document.documentElement.lang)}</small>
            </button>
          ))}
        </div>
      ) : tab === "JSON" ? (
        <textarea
          className="code"
          value={raw}
          aria-label={tr("工作流 JSON")}
          onChange={(e) => setRaw(e.target.value)}
          spellCheck={false}
        />
      ) : (
        <div
          className="flow"
          onDoubleClick={(event) => {
            if ((event.target as Element).classList.contains("react-flow__pane")) {
              add(true)
              inspect(true)
            }
          }}
        >
          {ready && (
            <ReactFlow<Node, Edge>
              key={JSON.stringify(Object.keys(graph))}
              colorMode="dark"
              fitView
              fitViewOptions={{ padding: 0.12 }}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              onPaneClick={() => {
                inspect(false)
                nodeSelected("")
              }}
              onConnect={({ source, target, sourceHandle, targetHandle }) => {
                if (
                  !targetHandle ||
                  source === target ||
                  !Object.hasOwn(graph[target].inputs, targetHandle)
                )
                  return
                const g = structuredClone(graph)
                g[target].inputs[targetHandle] = [source, Number(sourceHandle)]
                change(g)
              }}

              minZoom={0.08}
              onInit={(instance) => {
                viewport.current = instance
              }}
              nodes={nodes}
              onNodesChange={(changes) => {
                const layoutChanges = changes.filter(
                  (c) => c.type === "dimensions" || c.type === "position",
                )
                if (layoutChanges.length) updateLayout(applyNodeChanges(layoutChanges, nodes))
              }}
              onNodeDragStop={() => remember()}
              onNodeDragStart={(_, node) => select(node.id)}
              edges={flow.edges.map((edge) => {
                const active = edge.source === selected || edge.target === selected
                return {
                  ...edge,
                  style: {
                    ...edge.style,
                    opacity: active || !editing ? 1 : 0.48,
                    strokeWidth: active ? 3 : 1.6,
                  },
                }
              })}
              zoomOnDoubleClick={false}
              nodesConnectable
              nodesDraggable
              deleteKeyCode={null}
              onNodeClick={(_, node) => {
                nodeSelected(node.id)
                select(node.id)
                add(false)
                inspect(true)
              }}
            >
              <Background gap={22} size={1.35} color="#45474b" />
              <ViewControls />
              <Panel position="bottom-center" className="graph-stats">
                {flow.nodes.length} {tr("个节点 ·")} {flow.edges.length} {tr("条连线")}
              </Panel>
            </ReactFlow>
          )}
          {editing && (
            <NodeEditor
              key={String(adding)}
              startAdding={adding}
              dismiss={() => {
                inspect(false)
                add(false)
              }}
              graph={graph}
              defs={defs}
              loadDefinition={loadDefinition}
              selected={selected}
              models={models}
              online={online}
              editNode={editNode}
              report={setIssues}
              change={(next, id) => {
                change(next)
                select(id)
              }}
            />
          )}
        </div>
      )}
    </section>
  )
}
