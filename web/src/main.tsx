import { createRoot } from "react-dom/client"
import { lazy, Suspense, useState, useEffect, useRef } from "react"
import Markdown from "react-markdown"
import {
  BotMessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  LayoutGrid,
  Blocks,
  Check,
  ChevronRight,
  CircleHelp,
  Download,
  ScanSearch,
  Copy,
  Ellipsis,
  FileJson,
  ListChecks,
  History,
  Images,
  Layers3,
  LoaderCircle,
  MessageSquare,
  PanelLeft,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SquarePen,
  Trash2,
  Workflow,
} from "lucide-react"
import {
  activeJob,
  type Session,
  type Job,
  type Graph,
  type Summary,
  type Status,
  type Options,
} from "../../shared/types"
import { api, download, stream, errorText, token } from "./api"
import { Modal, Empty } from "./ui"
import { ideas, type Idea } from "./ideas"
import { Inspiration } from "./home"
import { Composer, ratios } from "./composer"
import { JobList } from "./jobs"
import "./style.css"
import "./split.css"
import { Starter, starterFor, initialIdea } from "./starter"
import { Engine, engineBusy, engineLabel } from "./engine"
import { Library } from "./resources"
import { Revisions } from "./versions"
import { Native } from "./native"
const Canvas = lazy(() => import("./canvas"))
const emptyOptions: Options = { mode: "agent" }
const mobile = () => window.innerWidth <= 800
const docked = window.matchMedia("(min-width: 520px)")
// Only known catalog entries can prefill a new draft. Never auto-send a deep link.
const params = new URLSearchParams(location.hash.slice(1))
const preset = ideas.find((item) => item.id === params.get("idea"))
const shape = params.get("ratio") || ""
const size = Object.hasOwn(ratios, shape)
  ? ratios[shape]
  : ratios[preset?.tile === undefined ? "16:9" : "3:2"]
const stepsFromLink = Number(params.get("steps"))
function App() {
  const [side, toggle] = useState(() => docked.matches)
  const [panel, show] = useState("")
  const [text, setText] = useState(preset?.prompt || "")
  const [items, setItems] = useState<Summary[]>([])
  const [chat, setChat] = useState<Session>()
  const [jobs, setJobs] = useState<Job[]>([])
  const [status, setStatus] = useState<Status>()
  const [options, setOptions] = useState<Options>(() =>
    preset
      ? {
          mode: "agent",
          seed: preset.seed,
          steps: [20, 30, 40, 50].includes(stepsFromLink) ? stepsFromLink : 30,
          cfg: 7,
          width: size[0],
          height: size[1],
        }
      : emptyOptions,
  )
  const [toast, tell] = useState("")
  const [waiting, setWaiting] = useState("")
  const [busy, setBusy] = useState(false)
  const [reply, setReply] = useState("")
  const [steps, setSteps] = useState<string[]>([])
  const [search, query] = useState("")
  const [nodes, setNodes] = useState<string[]>([])
  const [target, setTarget] = useState<Summary>()
  const [models, setModels] = useState<string[]>()
  const [login, setLogin] = useState(false)
  const [loginError, setLoginError] = useState("")
  const time = useRef(0)
  const input = useRef<HTMLTextAreaElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const cancelTurn = useRef<AbortController | null>(null)
  const seq = useRef(0)
  const welcome = !waiting && !chat?.messages.length && !chat?.revision
  const current = jobs.filter((j) => j.session === chat?.id)
  const active = jobs.filter(activeJob)
  const online = !!status?.online
  const initializing = engineBusy(status)
  const [localDirty, setDirty] = useState(false)
  const [nativeDirty, setNativeDirty] = useState(false)
  const dirty = localDirty || nativeDirty
  const [draft, setDraft] = useState<Graph>()
  const [historyTarget, setHistoryTarget] = useState<{ id: string; revision: number }>()
  const [wide, expand] = useState(false)
  const [canvasMode, setCanvasMode] = useState(sessionStorage.getItem("studio.canvas"))
  const native =
    !localDirty &&
    (nativeDirty ||
      (canvasMode !== "light" &&
        (status?.phase === "ready" || (status?.phase === "external" && canvasMode === "native"))))
  function selectCanvas(mode: "native" | "light") {
    if (dirty) return notify("请先保存或放弃画布修改")
    sessionStorage.setItem("studio.canvas", mode)
    setCanvasMode(mode)
  }
  const [starter, setStarter] = useState(() =>
    starterFor(
      preset ?? initialIdea,
      preset ? size : undefined,
      [20, 30, 40, 50].includes(stepsFromLink) ? stepsFromLink : 30,
    ),
  )
  const model = chat?.revision ? chat : starter.workflow
  const missingCheckpoint = Object.values(model.graph).some(
    (node) => node.class_type === "CheckpointLoaderSimple" && !node.inputs.ckpt_name,
  )
  function selectExample(idea: Idea) {
    if (!welcome) return choose(idea.prompt)
    if (dirty) {
      close()
      return notify("请先保存或放弃画布修改")
    }
    const next = starterFor(idea)
    setStarter(next)
    setOptions({
      ...options,
      mode: "agent",
      seed: idea.seed,
      steps: 30,
      width: next.width,
      height: next.height,
    })
    setText(idea.prompt)
    expand(false)
    close()
    requestAnimationFrame(focusPrompt)
  }
  const output = current.find((j) => j.revision === model.revision && j.assets.length)
  function goCanvas() {
    close()
    expand(mobile())
  }
  function choose(p: string) {
    close()
    expand(false)
    setOptions({ ...options, mode: "agent" })
    setText(p)
    requestAnimationFrame(focusPrompt)
  }
  async function confirmRun() {
    if (dirty) return notify("请先保存或放弃画布修改")
    if (!model.revision) {
      try {
        await save(model.graph, model.title)
      } catch (e) {
        return fail(e)
      }
    }
    show("确认运行")
  }
  useEffect(() => {
    if (!dirty) return
    const guard = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", guard)
    return () => window.removeEventListener("beforeunload", guard)
  }, [dirty])
  function notify(value: string) {
    clearTimeout(time.current)
    tell(value)
    time.current = window.setTimeout(() => tell(""), 4700)
  }
  function fail(e: unknown) {
    notify(errorText(e))
  }
  async function refresh() {
    const [items, status, jobs] = await Promise.all([
      api<Summary[]>("/sessions"),
      api<Status>("/status"),
      api<Job[]>("/jobs"),
    ])
    setItems(items)
    setStatus(status)
    setJobs(jobs)
  }
  useEffect(() => {
    const onLogin = () => setLogin(true)
    const resize = () => toggle(docked.matches)
    docked.addEventListener("change", resize)
    if (preset) history.replaceState(null, "", location.pathname + location.search)
    window.addEventListener("login", onLogin)
    refresh().catch(fail)
    return () => {
      docked.removeEventListener("change", resize)
      window.removeEventListener("login", onLogin)
    }
  }, [login])
  useEffect(() => {
    if (login) return
    const timer = setInterval(
      () => {
        if (document.visibilityState === "visible")
          api<Status>("/status")
            .then(setStatus)
            .catch(() => setStatus((prev) => prev && { ...prev, online: false }))
      },
      initializing ? 2500 : 25000,
    )
    return () => clearInterval(timer)
  }, [initializing, login])
  const [refreshKey, refreshCatalog] = useState(0)
  useEffect(() => {
    if (!online) {
      setModels(undefined)
      setNodes([])
      return
    }
    let active = true
    api<string[]>("/models")
      .then((list) => active && setModels(list))
      .catch(fail)
    if (panel === "模型与节点")
      api<string[]>("/nodes")
        .then((list) => active && setNodes(list))
        .catch(fail)
    return () => {
      active = false
    }
  }, [online, refreshKey])
  useEffect(() => {
    if (!active.length) return
    const timer = setInterval(() => api<Job[]>("/jobs").then(setJobs).catch(fail), 2600)
    return () => clearInterval(timer)
  }, [active.length])
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [reply, waiting, chat?.id, chat?.revision, steps, current[0]?.status])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && !login && !panel) {
        if (e.key.toLowerCase() === "k") {
          e.preventDefault()
          openPanel("搜索对话")
        }
        if (e.key.toLowerCase() === "o" && e.shiftKey) {
          e.preventDefault()
          reset()
        }
      }
      if (!panel && !docked.matches && e.key === "Escape") toggle(false)
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  })
  function openPanel(name: string) {
    query("")
    show(name)
    if (!docked.matches) toggle(false)
    if (name === "模型与节点" || name === "设置") void checkStatus()
    if (["任务队列", "作品库", "工作流版本"].includes(name))
      api<Job[]>("/jobs").then(setJobs).catch(fail)
  }
  async function checkStatus() {
    try {
      const current = await api<Status>("/status")
      setStatus(current)
      if (current.online) refreshCatalog((key) => key + 1)
    } catch (e) {
      fail(e)
    }
  }
  async function retryEngine() {
    try {
      setStatus(await api<Status>("/engine/retry", "POST"))
    } catch (e) {
      fail(e)
    }
  }
  function close() {
    show("")
  }
  function focusPrompt() {
    input.current?.focus({ preventScroll: true })
    input.current?.closest(".compose")?.scrollIntoView({ block: "nearest" })
  }
  function reset(value?: Session) {
    if (busy) return notify("请先等待当前操作完成或停止生成")
    if (dirty) {
      close()
      if (!docked.matches) toggle(false)
      return notify("请先保存或放弃画布修改")
    }
    expand(false)
    seq.current++
    setChat(value)
    setStarter(starterFor(initialIdea))
    setText("")
    setOptions(emptyOptions)
    close()
    if (!docked.matches) toggle(false)
    if (!value && !mobile()) requestAnimationFrame(() => focusPrompt())
  }
  async function open(id: string, canvas = false) {
    if (busy) return notify("当前操作尚未完成")
    if (dirty) {
      close()
      return notify("请先保存或放弃画布修改")
    }
    const ticket = ++seq.current
    try {
      const s = await api<Session>("/sessions/" + id)
      if (ticket !== seq.current) return
      reset(s)
      if (canvas) goCanvas()
    } catch (e) {
      fail(e)
    }
  }
  async function ensureChat() {
    if (chat) return chat
    const s = await api<Session>("/sessions", "POST")
    setChat(s)
    return s
  }
  async function send(check = false) {
    if (busy) return
    if (nativeDirty) return notify("请先点击「读取到 Agent」保存原生画布修改")
    if (dirty) return notify("请先保存或放弃画布修改")
    const prompt = check ? "/check" : text.trim()
    if (!prompt) {
      focusPrompt()
      return notify("请输入描述或选择示例")
    }
    const controller = new AbortController()
    cancelTurn.current = controller
    seq.current++
    setBusy(true)
    setWaiting(prompt)
    if (!check) setText("")
    setReply("")
    setSteps([])
    try {
      const s = await ensureChat()
      const initialGraph =
        !s.revision &&
        (check ||
          options.mode === "inspect" ||
          /^(改成|修改|调整|检查|诊断|解释|步数|种子|设置|提示词|负向|正向|采样|\/(check|set|connect|remove|add)\b)/.test(
            prompt,
          ))
          ? starter.workflow.graph
          : undefined
      const result = await stream(
        s.id,
        {
          initialGraph,
          text: prompt,
          options: check ? { mode: "inspect" } : options,
          revision: s.revision,
        },
        controller.signal,
        (e) => {
          if (e.type === "delta") setReply((t) => t + e.value)
          if (e.type === "draft") setDraft(e.graph)
          if (e.type === "tool") setSteps((v) => [...v, e.value])
        },
      )
      setChat(result)
      if (!check) setOptions({ mode: options.mode })
    } catch (e) {
      if (!check) setText(prompt)
      if (!controller.signal.aborted) fail(e)
    } finally {
      setWaiting("")
      setBusy(false)
      setDraft(undefined)
      cancelTurn.current = null
      refresh().catch(fail)
    }
  }
  async function save(graph: Graph, label: string) {
    setBusy(true)
    seq.current++
    try {
      const s = await ensureChat()
      const result = await api<Session>("/sessions/" + s.id + "/graph", "PUT", {
        revision: s.revision,
        graph,
        label,
      })
      setChat(result)
      notify("已保存工作流 v" + result.revision)
      refresh().catch(fail)
    } finally {
      setBusy(false)
    }
  }
  async function upload(f: File) {
    if (busy) return
    if (dirty) return notify("请先保存或放弃画布修改")
    setBusy(true)
    seq.current++
    try {
      if (f.size > 2 * 1024 * 1024) throw Error("JSON 文件不能超过 2 MB")
      const data = JSON.parse(await f.text())
      if (!data || Array.isArray(data.nodes)) throw Error("请在 ComfyUI 导出 API 格式工作流后导入")
      await save(data.prompt?.class_type ? data : data.prompt || data, f.name.slice(0, 80))
      goCanvas()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  async function run() {
    if (busy || !chat) return
    setBusy(true)
    try {
      const job = await api<Job>("/sessions/" + chat.id + "/run", "POST", { revision: chat.revision })
      setJobs((list) => [job, ...list])
      close()
      notify("已提交至 ComfyUI")
    } catch (e) {
      close()
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  async function cancel(job: Job) {
    try {
      const result = await api<Job>("/jobs/" + job.id + "/cancel", "POST")
      setJobs((list) => list.map((j) => (j.id === result.id ? result : j)))
      if (activeJob(result)) notify("服务未确认取消，正在同步状态")
    } catch (e) {
      close()
      fail(e)
    }
  }
  function inspectVersion(target: { session: string; revision: number }) {
    setHistoryTarget({ id: target.session, revision: target.revision })
    openPanel("工作流版本")
  }
  async function restoreVersion(session: Session, graph: Graph, revision: number) {
    if (busy || dirty) return notify("请先保存画布并等待当前操作完成")
    if (session.revision === revision) return open(session.id, true)
    if (!confirm("从 v" + revision + " 创建新版本？后续版本仍会保留。")) return
    setBusy(true)
    try {
      const next = await api<Session>("/sessions/" + session.id + "/graph", "PUT", {
        graph,
        revision: session.revision,
        label: "恢复 v" + revision,
      })
      setChat(next)
      setText("")
      setOptions(emptyOptions)
      goCanvas()
      refresh().catch(fail)
    } finally {
      setBusy(false)
    }
  }
  async function queued(job: string, source: Pick<Session, "id" | "revision">) {
    const ticket = seq.current
    try {
      const result = await api<Job>("/jobs/native", "POST", {
        job,
        session: source.revision ? source.id : undefined,
        revision: source.revision,
      })
      if (
        ticket === seq.current &&
        source.id === model.id &&
        !busy &&
        (!source.revision || result.session === source.id)
      ) {
        const current = await api<Session>("/sessions/" + result.session)
        if (ticket === seq.current) setChat(current)
      }
      await refresh()
      notify("原生任务已加入工作台队列")
    } catch (e) {
      fail(e)
    }
  }
  const filtered = items.filter(
    (s) => (panel !== "工作流库" || s.revision) && s.title.toLowerCase().includes(search.toLowerCase()),
  )
  const art = panel === "作品库"
  const nav = [
    { name: "工作流库", icon: Layers3 },
    { name: "作品库", icon: Images },
    {
      name: "任务队列",
      short: "队列",
      icon: ListChecks,
      extra: active.length ? <small>{active.length}</small> : null,
    },
    { name: "模型与节点", icon: Blocks, short: "模型" },
    { name: "创作灵感", icon: LayoutGrid, short: "灵感" },
  ]
  return (
    <div className={"app " + (side ? "expanded" : "")}>
      {side && <div className="shade" onClick={() => toggle(false)} />}
      <aside id="sidebar" aria-label="工作区侧栏">
        <div className="brand">
          <img src="/logo.svg?v=azure2" alt="" />
          <span>ComfyUI-Agent</span>
          <button className="icon" aria-label="收起侧栏" title="收起侧栏" onClick={() => toggle(false)}>
            <PanelLeftClose />
          </button>
        </div>
        <button className="new" aria-label="新建对话" title="新建对话" onClick={() => reset()}>
          <Plus size={19} />
          <span>新建对话</span>
        </button>
        <nav>
          {nav.map(({ name, icon: Icon, extra }) => (
            <button key={name} onClick={() => openPanel(name)}>
              <Icon />
              {name}
              {extra}
            </button>
          ))}
        </nav>
        <div className="recent">
          最近对话
          <button
            className="icon"
            aria-label="搜索对话"
            title="搜索对话"
            onClick={() => openPanel("搜索对话")}
          >
            <Search size={16} />
          </button>
        </div>
        <div className="history">
          {items.length === 0 && <div className="muted">暂无对话记录</div>}
          {items.map((s) => (
            <div className={chat?.id === s.id ? "current" : ""} key={s.id}>
              <button onClick={() => open(s.id)}>
                <MessageSquare size={15} />
                <span className="cut">{s.title}</span>
              </button>
              <button
                aria-label="管理对话"
                onClick={() => {
                  setTarget(s)
                  openPanel("管理对话")
                }}
              >
                <Ellipsis size={17} />
              </button>
            </div>
          ))}
        </div>
        <nav className="lower">
          <button onClick={() => openPanel("使用指南")}>
            <CircleHelp />
            使用指南
          </button>
        </nav>
      </aside>
      <main className={"workspace " + (wide ? "wide" : "")}>
        <header className="top">
          <button
            className="icon"
            aria-label="切换侧栏"
            aria-controls="sidebar"
            aria-expanded={side}
            title="展开侧栏"
            onClick={() => toggle(true)}
          >
            <PanelLeft />
          </button>
          <span className="divider" />
          <strong className="wordmark">
            <img src="/logo.svg?v=azure2" width="24" height="24" alt="" />
            ComfyUI-Agent
          </strong>
          <span className="compact-title cut">
            {model.title}
            {dirty ? " *" : ""}
          </span>
          <div className="engine" aria-label="画布模式">
            <button aria-pressed={!native} onClick={() => selectCanvas("light")}>
              <Workflow size={16} />
              工作流
            </button>
            <button
              aria-pressed={native}
              onClick={() => {
                if (dirty) return notify("请先保存或放弃画布修改")
                if (!online && status?.phase !== "external") return openPanel("设置")
                selectCanvas("native")
              }}
            >
              原生 ComfyUI
            </button>
            <span className="cut" title={model.title}>
              {model.title} · {model.revision ? "v" + model.revision : "示例"}
              {dirty ? " *" : ""}
            </span>
          </div>
          <div className="spacer" />
          <button
            className="status"
            aria-label="连接设置"
            title={engineLabel(status) + " · 连接设置"}
            onClick={() => openPanel("设置")}
          >
            {initializing ? (
              <LoaderCircle size={13} className="spin" />
            ) : (
              <i className={online ? "on" : ""} />
            )}
            {engineLabel(status)}
            <Settings size={16} />
          </button>
          <button
            className="outline"
            aria-label={wide ? "返回对话" : "工作流画布"}
            title={wide ? "返回对话" : "展开画布"}
            onClick={() => expand(!wide)}
          >
            {wide ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            <span>{wide ? "显示 Agent" : "收起 Agent"}</span>
            <b>{wide ? "对话" : "画布"}</b>
          </button>
        </header>
        <div className="rail" role="toolbar" aria-label="工作台工具">
          {nav.map(({ name, icon: Icon, extra, short }) => (
            <button key={name} aria-label={name} title={name} onClick={() => openPanel(name)}>
              <Icon />
              <span>{short ?? name}</span>
              {extra}
            </button>
          ))}
          <div className="spacer" />
          <button aria-label="使用指南" title="使用指南" onClick={() => openPanel("使用指南")}>
            <CircleHelp />
          </button>
        </div>
        <div className="studio">
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="调整 Agent 宽度"
            tabIndex={0}
            className="split-handle"
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId))
                e.currentTarget
                  .closest("main")
                  ?.style.setProperty(
                    "--agent-width",
                    e.clientX - e.currentTarget.parentElement!.getBoundingClientRect().left + "px",
                  )
            }}
            onDoubleClick={(e) => e.currentTarget.closest("main")?.style.removeProperty("--agent-width")}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight"].includes(e.key))
                e.currentTarget
                  .closest("main")
                  ?.style.setProperty(
                    "--agent-width",
                    e.currentTarget.parentElement!.getBoundingClientRect().width +
                      (e.key === "ArrowLeft" ? -24 : 24) +
                      "px",
                  )
            }}
          />
          <div className="agent-bar">
            <BotMessageSquare size={19} />
            <b>Agent</b>
            <small className="cut">{status?.model || "本地模式"}</small>
            <div className="spacer" />
            <button
              className="icon"
              aria-label="历史对话"
              title="历史对话"
              onClick={() => openPanel("搜索对话")}
            >
              <History />
            </button>
            <button className="icon" aria-label="新建对话" title="新建对话" onClick={() => reset()}>
              <SquarePen />
            </button>
          </div>
          {welcome ? (
            <Starter
              sample={starter}
              select={selectExample}
              choose={choose}
              check={() => void send(true)}
              browse={() => openPanel("创作灵感")}
            />
          ) : (
            <div className="feed">
              <div className="column">
                {chat?.messages.map((m, i) => (
                  <article key={i} className={m.role}>
                    {m.role === "assistant" ? (
                      <>
                        <div className="name">
                          <img src="/logo.svg?v=azure2" alt="" />
                          ComfyUI-Agent
                          <button
                            className="icon copy"
                            aria-label="复制回复"
                            title="复制回复"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(m.text)
                                notify("已复制回复")
                              } catch {
                                notify("复制失败，请选中文字后复制")
                              }
                            }}
                          >
                            <Copy />
                          </button>
                        </div>
                        <Trace steps={m.tools} />
                        <Markdown
                          skipHtml
                          components={{ img: () => null, a: ({ children }) => <span>{children}</span> }}
                        >
                          {m.text}
                        </Markdown>
                      </>
                    ) : (
                      m.text
                    )}
                  </article>
                ))}
                {waiting && (
                  <>
                    <article className="user">{waiting}</article>
                    <article className="assistant">
                      <div className="name">
                        <img src="/logo.svg?v=azure2" alt="" />
                        ComfyUI-Agent <LoaderCircle size={15} className="spin" />
                      </div>
                      <Trace steps={steps} />
                      <p>{reply}</p>
                    </article>
                  </>
                )}
                {!!chat?.revision && !waiting && (
                  <div className="result">
                    <button className="open-graph" onClick={() => goCanvas()}>
                      <Workflow />
                      <span>
                        工作流 v{chat.revision}
                        <small>{Object.keys(chat.graph).length} 个节点</small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                    <div className="result-actions">
                      <button disabled={busy} onClick={() => send(true)}>
                        <ScanSearch size={15} />
                        检查工作流
                      </button>
                      <button onClick={() => download(chat.title, chat.graph)}>
                        <Download size={15} />
                        导出
                      </button>
                      <button
                        className="primary"
                        disabled={
                          busy || current.some((j) => j.revision === chat.revision && activeJob(j))
                        }
                        onClick={confirmRun}
                      >
                        <Play size={14} />
                        运行工作流
                      </button>
                    </div>
                  </div>
                )}
                {!!current.length && <JobList jobs={current} cancel={cancel} inspect={inspectVersion} />}
                <div ref={end} />
              </div>
            </div>
          )}
          <div className="column dock">
            <Composer
              input={input}
              text={text}
              setText={setText}
              options={options}
              change={setOptions}
              send={() => void send()}
              busy={busy}
              stop={() => cancelTurn.current?.abort()}
              online={online}
              hasGraph={!!chat?.revision}
              notify={notify}
              upload={upload}
            />
          </div>
        </div>
        <div className="right-pane">
          {!native && (
            <div className="editor">
              <Suspense fallback={<span className="toast">加载画布中…</span>}>
                <Canvas
                  key={model.id + ":" + model.revision}
                  chat={model}
                  preview={
                    !model.revision ? { cover: starter.idea } : output ? { job: output } : undefined
                  }
                  online={online}
                  models={models ?? []}
                  save={save}
                  notify={notify}
                  ask={choose}
                  locked={busy}
                  onDirty={setDirty}
                  importGraph={() => file.current?.click()}
                  run={confirmRun}
                />
              </Suspense>
            </div>
          )}
          {native && status && (
            <Native
              key={status.comfyUI || status.comfy}
              managed={!!status.version}
              url={status.comfyUI || status.comfy}
              model={model}
              preview={draft}
              locked={busy}
              dirty={nativeDirty}
              changed={setNativeDirty}
              queued={queued}
              run={confirmRun}
              versions={() =>
                model.revision
                  ? inspectVersion({ session: model.id, revision: model.revision })
                  : notify("请先保存工作流")
              }
              notify={notify}
              save={save}
            />
          )}
        </div>
      </main>
      <input
        ref={file}
        type="file"
        accept=".json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) {
            close()
            void upload(f)
          }
          e.target.value = ""
        }}
      />
      {panel && (
        <Modal large={panel === "创作灵感"} title={panel} close={close}>
          {["搜索对话", "工作流库"].includes(panel) && (
            <>
              <div className="row">
                <input
                  autoFocus
                  placeholder={panel === "工作流库" ? "查找工作流" : "搜索对话标题"}
                  value={search}
                  onChange={(e) => query(e.target.value)}
                />
                {panel === "工作流库" && (
                  <button className="secondary" onClick={() => file.current?.click()}>
                    <FileJson size={15} />
                    导入
                  </button>
                )}
              </div>
              <div className="versions">
                {filtered.map((s) => (
                  <button key={s.id} onClick={() => open(s.id, panel === "工作流库")}>
                    <span className="cut">{s.title}</span>
                    <small>{s.revision ? "v" + s.revision : "对话"}</small>
                  </button>
                ))}
              </div>
              {!filtered.length && <Empty>{search ? "没有匹配的结果" : "还没有记录"}</Empty>}
            </>
          )}
          {panel === "管理对话" && target && (
            <form
              className="fields"
              onSubmit={async (e) => {
                e.preventDefault()
                try {
                  const s = await api<Session>("/sessions/" + target.id, "PATCH", {
                    title: new FormData(e.currentTarget).get("title"),
                  })
                  if (chat?.id === s.id) setChat(s)
                  close()
                  await refresh()
                } catch (e) {
                  close()
                  fail(e)
                }
              }}
            >
              <label>
                对话标题
                <input name="title" defaultValue={target.title} maxLength={100} required />
              </label>
              <div className="row">
                <button
                  type="button"
                  className="bad"
                  onClick={async () => {
                    if (chat?.id === target.id && (busy || dirty)) {
                      close()
                      return notify("请先完成当前操作")
                    }
                    if (!window.confirm("将删除此对话的所有版本及任务记录。确认删除？")) return
                    try {
                      await api("/sessions/" + target.id, "DELETE")
                      sessionStorage.removeItem("layout:" + target.id)
                      if (chat?.id === target.id) reset()
                      close()
                      await refresh()
                    } catch (e) {
                      close()
                      fail(e)
                    }
                  }}
                >
                  <Trash2 size={16} />
                  删除对话
                </button>
                <div className="spacer" />
                <button className="primary">
                  <SquarePen size={16} />
                  保存
                </button>
              </div>
            </form>
          )}
          {(art || panel === "任务队列") && (
            <JobList jobs={jobs} open={open} inspect={inspectVersion} cancel={cancel} art={art} />
          )}
          {panel === "工作流版本" && historyTarget && (
            <Revisions
              {...historyTarget}
              jobs={jobs}
              restore={restoreVersion}
              cancel={cancel}
              notify={notify}
            />
          )}
          {panel === "创作灵感" && <Inspiration choose={selectExample} />}
          {panel === "确认运行" && chat && (
            <>
              <p>
                将使用{status?.phase === "external" ? "外部引擎 " + status.comfy : "本地引擎"}运行 v
                {chat.revision}，共 {Object.keys(chat.graph).length}{" "}
                个节点。执行将占用计算资源，请确认节点和参数可信。
              </p>
              {!online && <Engine status={status} refresh={checkStatus} retry={retryEngine} />}
              {online && missingCheckpoint && (
                <div className="runtime">
                  <strong>工作流尚未选择模型</strong>
                  <p>
                    {models?.length
                      ? "返回画布，点击 Checkpoint 加载器选择模型并保存。"
                      : status?.version
                        ? "将兼容的模型放入 data/comfyui/models/checkpoints/，在「模型与节点」刷新后选择。"
                        : "请在外部引擎安装兼容的 Checkpoint 模型。"}
                  </p>
                  <button className="secondary" onClick={() => choose("/demo")}>
                    试用无模型工作流
                  </button>
                </div>
              )}
              <div className="row">
                <button className="secondary" onClick={() => goCanvas()}>
                  检查画布
                </button>
                <button
                  className="primary"
                  disabled={busy || !online || missingCheckpoint}
                  onClick={run}
                >
                  <Play size={15} />
                  确认提交
                </button>
              </div>
            </>
          )}
          {(panel === "设置" || panel === "模型与节点") && (
            <>
              <Engine status={status} refresh={checkStatus} retry={retryEngine} />
              {panel === "模型与节点" && status?.resources ? (
                <Library
                  nodes={nodes}
                  refresh={checkStatus}
                  restarted={setStatus}
                  notify={notify}
                  blocked={busy || dirty || !!active.length}
                />
              ) : (
                <>
                  <strong>对话模型　{status?.model || "本地模式"}</strong>
                  <p>
                    在 .env 中配置 LLM_BASE_URL、LLM_MODEL 和 LLM_API_KEY 后重启，即可使用大模型对话。
                  </p>
                  <strong>Checkpoint 模型</strong>
                  <p>
                    {online && models?.length
                      ? models.join("、")
                      : status?.version
                        ? "将模型放入 data/comfyui/models/checkpoints/ 后点击刷新。发送 /demo 可直接测试出图，无需权重。"
                        : online
                          ? "尚未检测到模型"
                          : "引擎就绪后可查询已安装模型"}
                  </p>
                  {panel === "模型与节点" && online && nodes.length > 0 && (
                    <>
                      <strong>已加载 {nodes.length} 个节点</strong>
                      <input
                        placeholder="查找节点名称"
                        value={search}
                        onChange={(e) => query(e.target.value)}
                      />
                      <div className="node-list">
                        {nodes
                          .filter((n) => n.toLowerCase().includes(search.toLowerCase()))
                          .slice(0, 100)
                          .map((n) => (
                            <div key={n}>{n}</div>
                          ))}
                      </div>
                    </>
                  )}
                </>
              )}
              {token() && (
                <button
                  className="secondary"
                  onClick={() => {
                    sessionStorage.removeItem("access")
                    location.reload()
                  }}
                >
                  退出
                </button>
              )}
            </>
          )}
          {panel === "使用指南" && (
            <>
              <h4>导入与编辑</h4>
              <p>
                使用输入框内的图片图标上传图片，或用文件图标导入 API
                格式的工作流。点击节点编辑参数，拖动端口连线。保存后可在「版本」中恢复。
              </p>
              <h4>对话与诊断</h4>
              <p>
                本地模式支持「调整为 768×1024，30
                步」等指令。只想排查错误时，点击输入框内的「诊断」开启只读模式。
              </p>
              <h4>运行与结果</h4>
              <p>
                引擎就绪后，选择模型并确认运行。在「任务队列」查看进度，在「作品库」查看结果。输入 /demo
                可创建无需模型的测试工作流。
              </p>
            </>
          )}
        </Modal>
      )}
      {login && (
        <Modal title="访问工作区">
          <form
            className="fields"
            onSubmit={async (e) => {
              e.preventDefault()
              sessionStorage.setItem("access", String(new FormData(e.currentTarget).get("token")))
              try {
                await refresh()
                setLogin(false)
                setLoginError("")
              } catch {
                setLoginError("无法验证，请检查令牌与服务连接")
              }
            }}
          >
            <label>
              访问令牌
              <input name="token" type="password" autoComplete="current-password" required />
            </label>
            {loginError && <p className="bad">{loginError}</p>}
            <button className="primary">进入工作区</button>
          </form>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
function Trace({ steps }: { steps: string[] }) {
  return (
    <div className="trace">
      {steps.map((t, i) => (
        <span key={i}>
          <Check size={12} />
          {t}
        </span>
      ))}
    </div>
  )
}
createRoot(document.getElementById("root")!).render(<App />)
