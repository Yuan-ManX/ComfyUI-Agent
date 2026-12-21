import { tr, useLanguage, setLanguage, languages } from "./i18n.ts"
import { createRoot } from "react-dom/client"
import { lazy, Suspense, useState, useEffect, useRef } from "react"
import Markdown from "react-markdown"
import {
  Languages,
  BotMessageSquare,
  SlidersHorizontal,
  ArrowDown,
  Maximize,
  Minimize,
  PanelsTopLeft,
  ChevronDown,
  Terminal,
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
import { Tuning } from "./tuning"
import { JobList } from "./jobs"
import "./style.css"
import "./split.css"
import { Starter, starterFor, initialIdea } from "./starter"
import { Engine, engineBusy, engineLabel } from "./engine"
import { Library } from "./resources"
import { Revisions } from "./versions"
import { instructionLabel } from "./workflow-tools"
import { RepairReview } from "./repair"
import { BranchPrompt } from "./branch-prompt"
import { branchRequest, type BranchEdit } from "../../shared/branch-prompt"
import { SamplingReview } from "./sampling"
import { samplingRequest, type Sampling } from "../../shared/sampling"
import { impactNode } from "../../shared/impact"
import {
  controls,
  parseControl,
  nodeInstruction,
  removesNode,
  readControls,
  type Action,
  type NativeEntry,
  type CanvasHandle,
} from "../../shared/controls"
import { Outline } from "./node-list"
import { Commands } from "./commands"
import { Changes } from "./changes"
import { outputQuery, type RunScope } from "../../shared/branches"
import { RunReview } from "./run-review"
import "./studio.css"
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
function LanguagePicker() {
  const current = useLanguage()
  return (
    <label className="language-picker" title={tr("语言")}>
      <Languages size={16} aria-hidden="true" />
      <span aria-hidden="true">{current.split("-")[0].toUpperCase()}</span>
      <select
        value={current}
        aria-label={tr("语言")}
        onChange={(event) => setLanguage(event.target.value)}
      >
        {Object.entries(languages).map(([key, name]) => (
          <option key={key} value={key} lang={key}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}
function App() {
  const lang = useLanguage()
  useEffect(() => {
    document.title = "ComfyUI-Agent： " + tr("创作工作台")
  }, [lang])
  const [side, toggle] = useState(() => docked.matches)
  const [agentWidth, setAgentWidth] = useState(() => {
    const width = Number(sessionStorage.getItem("studio.width"))
    return width >= 332 && width <= 630 ? width : undefined
  })
  function resizeAgent(width?: number) {
    setAgentWidth(width)
    if (width) sessionStorage.setItem("studio.width", String(width))
    else sessionStorage.removeItem("studio.width")
  }
  const controlRef = useRef<CanvasHandle>(null)
  const uploadPicker = useRef<(() => void) | null>(null)
  const [proposal, propose] = useState<{ session: Session; action: Action }>()
  const [registry, register] = useState<{ entries: NativeEntry[]; query: string }>()
  const [resourceFilter, setResourceFilter] = useState<{ tab: string; query: string }>()
  const [panel, show] = useState("")
  const [text, setText] = useState(preset ? tr(preset.prompt) : "")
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
  const feed = useRef<HTMLDivElement>(null)
  const [following, follow] = useState(true)
  function latest() {
    const el = feed.current
    if (el) el.scrollTop = el.scrollHeight
    follow(true)
  }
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
  const [tuning, setTuning] = useState<Graph>()
  const [tuningPending, markTuning] = useState(false)
  const canvasDirty = localDirty || nativeDirty
  const dirty = canvasDirty || tuningPending
  const unsaved = tuningPending ? tr("请先应用或关闭调参面板") : tr("请先保存或放弃画布修改")
  const [draft, setDraft] = useState<Graph>()
  const [historyTarget, setHistoryTarget] = useState<{ id: string; revision: number }>()
  const [wide, setWide] = useState(false)
  const [focused, setFocused] = useState(false)
  function expand(value: boolean) {
    setFocused(false)
    setWide(value)
  }
  function leaveFocus() {
    setFocused(false)
    if (mobile()) setWide(false)
  }
  function locate(id?: string) {
    if (!docked.matches) toggle(false)
    void control(id ? { name: "focus", arg: id } : { name: "fit" }).catch(fail)
  }
  const [canvasMode, setCanvasMode] = useState(sessionStorage.getItem("studio.canvas"))
  const native =
    !localDirty &&
    (nativeDirty || (canvasMode !== "light" && status?.resources && status.phase === "ready"))
  function selectCanvas(mode: "native" | "light") {
    if (dirty) return notify(unsaved)
    sessionStorage.setItem("studio.canvas", mode)
    setCanvasMode(mode)
    selectNode(undefined)
  }
  const [starter, setStarter] = useState(() =>
    starterFor(
      preset ?? initialIdea,
      preset ? size : undefined,
      [20, 30, 40, 50].includes(stepsFromLink) ? stepsFromLink : 30,
    ),
  )
  useEffect(() => {
    if (!chat?.revision && !dirty && !busy && starter.language !== lang)
      setStarter(
        starterFor(
          starter.idea,
          [starter.width, starter.height],
          Number(starter.workflow.graph[5].inputs.steps),
        ),
      )
  }, [lang, chat?.revision, dirty, busy, starter])
  const model = chat?.revision ? chat : starter.workflow
  const tuningOpen = tuning === model.graph
  function closeTuning() {
    if (busy || (tuningPending && !confirm(tr("放弃尚未应用的参数修改？")))) return
    setTuning(undefined)
    markTuning(false)
  }
  useEffect(() => {
    if (tuning && !tuningOpen) {
      setTuning(undefined)
      markTuning(false)
    }
  }, [tuning, tuningOpen])
  const draftOptions = chat?.revision
    ? options
    : { width: starter.width, height: starter.height, ...options }
  const [selection, selectNode] = useState<{
    graph: Graph
    id: string
    edit?: boolean
    field?: string
  }>()
  const [sampling, setSampling] = useState<{ request: Sampling; graph: Graph; typed: boolean }>()
  const [branchError, setBranchError] = useState("")
  const [branch, setBranch] = useState<{ edit: BranchEdit; graph: Graph; typed: boolean }>()
  function reviewBranch(edit: BranchEdit, typed = false) {
    if (busy) return notify(tr("请等待当前操作完成"))
    if (dirty) return notify(unsaved)
    if (options.mode === "inspect") return notify(tr("请先退出只读诊断"))
    setBranchError("")
    setBranch({ edit, graph: model.graph, typed })
    openPanel("分支提示词")
  }
  function reviewSampling(request: Sampling, typed = false) {
    setSampling({ request, graph: model.graph, typed })
    openPanel("采样对照")
  }
  const activeNode = selection?.graph === model.graph ? selection.id : ""
  function nodeSelected(id: string) {
    if (id === activeNode) return
    selectNode(id && Object.hasOwn(model.graph, id) ? { graph: model.graph, id } : undefined)
  }
  function editNode(id: string, field?: string) {
    if (tuningPending) return notify(unsaved)
    if (busy || dirty) return notify(tr("请先完成当前操作并保存画布修改"))
    if (options.mode === "inspect") return notify(tr("请先退出只读诊断"))
    if (!Object.hasOwn(model.graph, id)) return notify(tr("请重新选择节点"))
    setTuning(undefined)
    if (field && !mobile()) controlRef.current?.control({ name: "focus", arg: id })
    selectNode({ graph: model.graph, id, edit: true, field })
    expand(false)
  }
  function selectExample(idea: Idea) {
    if (!welcome) return choose(tr(idea.prompt))
    if (dirty) {
      close()
      return notify(unsaved)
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
    if (!text || text === tr(starter.idea.prompt)) setText(tr(idea.prompt))
    expand(false)
    close()
  }
  const output = current.find((j) => j.revision === model.revision && j.assets.length)
  function goCanvas() {
    close()
    expand(mobile())
  }
  function choose(p: string) {
    if (tuningPending) return notify(unsaved)
    setTuning(undefined)
    close()
    expand(false)
    setOptions({ ...options, mode: "agent" })
    setText(p)
    requestAnimationFrame(focusPrompt)
  }
  const [scope, setScope] = useState<RunScope>("all")
  function confirmRun() {
    return reviewRun("all")
  }
  async function reviewRun(next: RunScope) {
    if (busy || dirty) return notify(unsaved)
    if (!model.revision) {
      try {
        await save(model.graph, model.title)
      } catch (e) {
        return fail(e)
      }
    }
    setScope(next)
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
    if (waiting || following) latest()
  }, [waiting, chat?.revision])
  useEffect(latest, [chat?.id])
  useEffect(() => {
    const column = feed.current?.firstElementChild
    if (!column || !following || wide || focused) return
    const observer = new ResizeObserver(() => {
      const el = feed.current
      if (el) el.scrollTop = el.scrollHeight
    })
    observer.observe(column)
    return () => observer.disconnect()
  }, [following, welcome, wide, focused])
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]") || login || panel || e.isComposing) return
      if (focused && e.key === "Escape") return leaveFocus()
      if (tuningOpen && !wide && e.key === "Escape") return closeTuning()
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j" && !focused) {
        e.preventDefault()
        if (tuningOpen && tuningPending) return notify(unsaved)
        setTuning(undefined)
        expand(false)
        requestAnimationFrame(focusPrompt)
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "/") {
        e.preventDefault()
        openPanel("全部指令")
        return
      }
      if (e.metaKey || e.ctrlKey) {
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
    setBranch(undefined)
    setSampling(undefined)
    setResourceFilter(undefined)
    register(undefined)
    show("")
  }
  function focusPrompt() {
    input.current?.focus({ preventScroll: true })
    input.current?.closest(".compose")?.scrollIntoView({ block: "nearest" })
  }
  function reset(value?: Session) {
    if (busy) return notify(tr("请先等待当前操作完成或停止生成"))
    if (dirty) {
      close()
      if (!docked.matches) toggle(false)
      return notify(unsaved)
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
    if (busy) return notify(tr("当前操作尚未完成"))
    if (dirty) {
      close()
      return notify(unsaved)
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
  async function control({ name, arg }: Action) {
    if (busy) return notify(tr("请等待当前操作完成"))
    if (options.mode === "inspect" && !readControls.includes(name)) return notify(tr("请先退出只读诊断"))
    if (
      dirty &&
      ![
        "save",
        "push",
        "undo",
        "redo",
        "fit",
        "focus",
        "jobs",
        "gallery",
        "commands",
        "settings",
      ].includes(name)
    )
      return notify(tr("请先保存画布修改"))
    switch (name) {
      case "repair":
        if (!chat?.revision) return notify(tr("请先保存工作流"))
        return openPanel("修复连线")
      case "branch":
        return reviewBranch({ output: arg!, side: "positive", text: "" })
      case "run":
        return reviewRun(!arg ? "all" : arg === "changed" ? "changed" : arg.split(","))
      case "jobs":
        return openPanel("任务队列")
      case "cancel": {
        const pending = current.filter(activeJob)
        if (!pending.length) return notify(tr("当前对话没有待取消的任务"))
        if (pending.length > 1) return openPanel("任务队列")
        if (confirm(tr("确认取消当前对话 v") + pending[0].revision + tr(" 的任务？")))
          await cancel(pending[0])
        return
      }
      case "workflows":
        return openPanel("工作流库")
      case "gallery":
        return openPanel("作品库")
      case "restore":
      case "versions": {
        const revision = arg ? Number(arg) : chat?.revision
        if (!chat || !revision || revision > chat.revision) return notify(tr("没有找到对应的工作流版本"))
        return inspectVersion({ session: chat.id, revision })
      }
      case "commands":
        return openPanel("全部指令")
      case "settings":
        return openPanel("设置")
      case "library":
      case "catalog":
      case "install":
      case "plugins": {
        const tab = { library: "模型", plugins: "插件", install: "待安装", catalog: "节点" }[name]
        if (!status?.resources && name !== "catalog") return notify(tr("此工作区未开放资源管理"))
        setResourceFilter({ tab, query: arg ?? "" })
        openPanel("模型与节点")
        if (!status?.resources) query(arg ?? "")
        return
      }
      case "restart":
      case "free": {
        if (!status?.resources) return notify(tr("此工作区未开放引擎管理"))
        if (active.length) return notify(tr("请等待任务结束"))
        if (
          !confirm(
            name === "restart"
              ? tr("确认重启内置引擎并重新加载原生画布？")
              : tr("确认卸载已加载模型并释放缓存？下次运行时将重新加载模型。"),
          )
        )
          return
        setBusy(true)
        try {
          if (name === "restart") setStatus(await api<Status>("/engine/restart", "POST"))
          else await api("/engine/free", "POST")
          notify(name === "restart" ? tr("正在重启内置引擎") : tr("已提交显存释放请求"))
        } finally {
          setBusy(false)
        }
        return
      }
      case "canvas":
        if (!status?.resources || !online) return notify(tr("请等待内置引擎和原生画布就绪"))
        selectCanvas("native")
        return goCanvas()
      case "light":
        selectCanvas("light")
        return goCanvas()
      case "import":
        return file.current?.click()
      case "export":
        return download(model.title, model.graph)
      case "upload":
        return uploadPicker.current?.()
      case "save":
        if (!dirty && model.revision) return notify(tr("画布已同步"))
        if (!dirty) return save(model.graph, model.title)
        break
      case "layout":
        if (!confirm(tr("重新整理节点位置？"))) return
        break
      case "native":
      case "push":
        if (!native) return notify(tr("请先切换到原生画布"))
        break
      case "focus":
      case "fit":
      case "undo":
      case "redo":
        break
      default:
        return
    }
    if (!controlRef.current) return notify(tr("请等待画布就绪"))
    if (["focus", "fit", "layout", "undo", "redo"].includes(name)) goCanvas()
    controlRef.current.control({ name, arg })
  }
  async function send(check = false, instruction?: string, consume = false, fromTuning = false) {
    if (busy) return
    if (fromTuning && (!tuningOpen || !instruction?.startsWith("/batch ") || options.mode === "inspect"))
      return
    const localAction = !check && parseControl(instruction ?? text.trim())
    if (localAction) {
      if (!instruction) setText("")
      await control(localAction).catch(fail)
      return
    }
    if (nativeDirty) return notify(tr("请先点击「读取到 Agent」保存原生画布修改"))
    if (canvasDirty || (tuningPending && !fromTuning)) return notify(unsaved)
    const prompt = check ? "/check" : (instruction ?? text.trim())
    if (!prompt) {
      focusPrompt()
      return notify(tr("请输入描述或选择示例"))
    }
    const branchEdit = branchRequest(prompt)
    if (branchEdit && !instruction) return reviewBranch(branchEdit, true)
    if (!check && !instruction && options.mode === "agent" && impactNode(prompt) === undefined) {
      const request = samplingRequest(
        prompt,
        model.graph,
        activeNode || (model.revision ? undefined : "5"),
      )
      if (request) return reviewSampling(request, true)
    }
    const nodeCommand = nodeInstruction(prompt, activeNode)
    if (
      options.mode === "agent" &&
      removesNode(nodeCommand ?? prompt) &&
      !confirm(tr("确认从当前工作流移除节点并断开相关连线？旧版本会保留。"))
    )
      return
    const controller = new AbortController()
    cancelTurn.current = controller
    seq.current++
    setBusy(true)
    setWaiting(prompt)
    if (!check && !instruction) setText("")
    setReply("")
    setSteps([])
    try {
      const s = await ensureChat()
      const initialGraph =
        !s.revision &&
        (check ||
          options.mode === "inspect" ||
          !!nodeCommand ||
          !!branchEdit ||
          prompt === "768×1024, steps 30" ||
          !!activeNode ||
          impactNode(prompt) !== undefined ||
          outputQuery(prompt) ||
          /^\/(tune|compare)\b/.test(prompt) ||
          /^(改成|修改|调整|检查|诊断|解释|步数|种子|设置|提示词|负向|正向|采样|\/(check|set|connect|insert|remove|add|batch|copy|disconnect|pick|choices)\b)/.test(
            prompt,
          ))
          ? starter.workflow.graph
          : undefined
      propose(undefined)
      const result = await stream(
        s.id,
        {
          initialGraph,
          selected: /^\d{1,16}$/.test(activeNode) ? activeNode : undefined,
          language: lang,
          text: prompt,
          options: check ? { mode: "inspect" } : instruction ? { mode: "agent" } : draftOptions,
          revision: s.revision,
        },
        controller.signal,
        (e) => {
          if (e.type === "done" && e.action) propose({ session: e.session, action: e.action })
          if (e.type === "delta") setReply((t) => t + e.value)
          if (e.type === "draft") setDraft(e.graph)
          if (e.type === "tool") setSteps((v) => [...v, e.value])
        },
      )
      if (
        activeNode &&
        result.revision &&
        (s.revision || initialGraph) &&
        (!!branchEdit ||
          instruction?.startsWith("/batch ") ||
          result.revision === s.revision ||
          /^\/(set|insert|tune|compare|pick|check)\b/.test(nodeCommand ?? prompt)) &&
        result.graph[activeNode]?.class_type === model.graph[activeNode].class_type
      ) {
        selectNode({ graph: result.graph, id: activeNode })
      }
      // A rejected edit returns the same revision. Keep the preview bound to the
      // original snapshot so a corrected draft can be submitted without reopening.
      setChat(branchEdit && result.revision === s.revision ? { ...result, graph: s.graph } : result)
      if (branchEdit && result.revision > s.revision) close()
      if (branchEdit && result.revision === s.revision)
        setBranchError(result.messages.at(-1)?.text ?? tr("分支校验失败，原工作流已保留。"))
      if (consume && result.revision > s.revision) setText("")
      if (!check && !instruction) setOptions({ mode: options.mode })
      if (
        (fromTuning || branchEdit || /^\/(?:compare|tune)\b/.test(prompt)) &&
        !s.revision &&
        result.revision
      ) {
        // A saved starter now owns its dimensions and sampling values.
        setOptions(({ width, height, steps, seed, cfg, ...rest }) => rest)
      }
    } catch (e) {
      if (!check && !instruction) setText(prompt)
      if (branchEdit) setBranchError(errorText(e))
      else if (!controller.signal.aborted) fail(e)
    } finally {
      setWaiting("")
      setBusy(false)
      setDraft(undefined)
      cancelTurn.current = null
      refresh().catch(fail)
    }
  }
  async function save(graph: Graph, label: string) {
    if (tuningPending) throw Error(unsaved)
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
      notify(tr("已保存工作流 v") + result.revision)
      refresh().catch(fail)
    } finally {
      setBusy(false)
    }
  }
  async function upload(f: File) {
    if (busy) return
    if (dirty) return notify(unsaved)
    setBusy(true)
    seq.current++
    try {
      if (f.size > 2 * 1024 * 1024) throw Error(tr("JSON 文件不能超过 2 MB"))
      const data = JSON.parse(await f.text())
      if (!data || Array.isArray(data.nodes)) throw Error(tr("请选择 API 格式的工作流 JSON 文件"))
      await save(data.prompt?.class_type ? data : data.prompt || data, f.name.slice(0, 80))
      goCanvas()
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  async function run(targets?: string[]) {
    if (busy || !chat) return
    setBusy(true)
    try {
      const path = "/sessions/" + chat.id + (targets ? "/run/outputs" : "/run")
      const job = await api<Job>(path, "POST", { revision: chat.revision, targets })
      setJobs((list) => [job, ...list])
      close()
      notify(tr("已加入工作台任务队列"))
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
      if (activeJob(result)) notify(tr("服务未确认取消，正在同步状态"))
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
    if (busy || dirty) return notify(tr("请先保存画布并等待当前操作完成"))
    if (session.revision === revision) return open(session.id, true)
    if (!confirm(tr("从 v") + revision + tr(" 创建新版本？后续版本仍会保留。"))) return
    setBusy(true)
    try {
      const next = await api<Session>("/sessions/" + session.id + "/graph", "PUT", {
        graph,
        revision: session.revision,
        label: tr("恢复 v") + revision,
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
        !tuningOpen &&
        source.id === model.id &&
        !busy &&
        (!source.revision || result.session === source.id)
      ) {
        const current = await api<Session>("/sessions/" + result.session)
        if (ticket === seq.current) setChat(current)
      }
      await refresh()
      notify(tr("原生任务已加入工作台队列"))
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
    <div className={"app " + (side ? "expanded" : "") + (focused ? " focus-mode" : "")}>
      {side && <div className="shade" onClick={() => toggle(false)} />}
      <aside id="sidebar" aria-label={tr("工作区侧栏")}>
        <div className="brand">
          <img src="/logo.svg?v=azure2" alt="" />
          <span>ComfyUI-Agent</span>
          <button
            className="icon"
            aria-label={tr("收起侧栏")}
            title={tr("收起侧栏")}
            onClick={() => toggle(false)}
          >
            <PanelLeftClose />
          </button>
        </div>
        <button
          className="new"
          aria-label={tr("新建对话")}
          title={tr("新建对话")}
          onClick={() => reset()}
        >
          <Plus size={19} />
          <span>{tr("新建对话")}</span>
          <kbd>{navigator.platform.startsWith("Mac") ? "⇧ ⌘ O" : "Ctrl ⇧ O"}</kbd>
        </button>
        <nav>
          {nav.map(({ name, icon: Icon, extra }) => (
            <button key={name} onClick={() => openPanel(name)}>
              <Icon />
              {tr(name)}
              {extra}
            </button>
          ))}
        </nav>
        <Outline
          graph={model.graph}
          selected={activeNode}
          pick={locate}
          fit={() => locate()}
          disabled={busy}
        />
        <div className="recent">
          {tr("最近对话")}
          <button
            className="icon"
            aria-label={tr("搜索对话")}
            title={tr("搜索对话")}
            onClick={() => openPanel("搜索对话")}
          >
            <Search size={16} />
          </button>
        </div>
        <div className="history">
          {items.length === 0 && (
            <div className="muted">
              <MessageSquare size={21} />
              {tr("暂无对话记录")}
            </div>
          )}
          {items.map((s) => (
            <div className={chat?.id === s.id ? "current" : ""} key={s.id}>
              <button onClick={() => open(s.id)}>
                <MessageSquare size={15} />
                <span className="cut">{instructionLabel(s.title)}</span>
              </button>
              <button
                aria-label={tr("管理对话")}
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
            {tr("使用指南")}
          </button>
        </nav>
      </aside>
      <main
        className={"workspace " + (wide || focused ? "wide" : "")}
        style={{ "--agent-width": agentWidth && agentWidth + "px" } as React.CSSProperties}
      >
        <header className="top">
          <button
            className="icon"
            aria-label={tr("切换侧栏")}
            aria-controls="sidebar"
            aria-expanded={side}
            title={tr("展开侧栏")}
            onClick={() => toggle(true)}
          >
            <PanelLeft />
          </button>
          <span className="divider" />
          <strong className="wordmark" aria-label="ComfyUI-Agent">
            <img src="/logo.svg?v=azure2" width="24" height="24" alt="" />
            <span>ComfyUI-Agent</span>
          </strong>
          <span className="compact-title cut">
            {model.revision ? model.title : tr(model.title)}
            {dirty ? " *" : ""}
          </span>
          <div className="engine" aria-label={tr("画布模式")}>
            <div className="canvas-switch">
              <button aria-pressed={!native} onClick={() => selectCanvas("light")}>
                <Workflow size={16} />
                {tr("工作流")}
              </button>
              <button
                aria-pressed={native}
                onClick={() => {
                  if (dirty) return notify(unsaved)
                  if (!online || !status?.resources) return openPanel("设置")
                  selectCanvas("native")
                }}
              >
                <PanelsTopLeft size={16} />
                {tr("原生画布")}
              </button>
            </div>
            <span className="cut" title={model.revision ? model.title : tr(model.title)}>
              {model.revision ? instructionLabel(model.title) : tr(model.title)} ·{" "}
              {model.revision ? "v" + model.revision : tr("示例")}
              {dirty ? " *" : ""}
            </span>
          </div>
          <div className="spacer" />
          {!!active.length && (
            <button
              className="queue-live"
              aria-label={tr("查看运行任务")}
              onClick={() => openPanel("任务队列")}
            >
              <LoaderCircle className="spin" size={15} />
              {active.length}
            </button>
          )}
          <LanguagePicker />
          <button
            className="command-trigger"
            title={tr("全部指令 (⌘ / 或 Ctrl /)")}
            aria-label={tr("打开指令面板")}
            onClick={() => openPanel("全部指令")}
          >
            <Terminal size={16} />
            <span>{tr("指令")}</span>
            <kbd>{navigator.platform.startsWith("Mac") ? "⌘ /" : "Ctrl /"}</kbd>
          </button>
          <button
            className="status"
            aria-label={tr("工作台设置")}
            title={engineLabel(status) + tr(" · 工作台设置")}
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
            aria-label={wide ? tr("返回对话") : tr("工作流画布")}
            title={wide ? tr("返回对话") : tr("展开画布")}
            onClick={() => expand(!wide)}
          >
            {wide ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            <span>{wide ? tr("显示 Agent") : tr("收起 Agent")}</span>
            <b>{wide ? tr("对话") : tr("画布")}</b>
          </button>
          <button
            className="icon focus-toggle"
            title={focused ? tr("退出专注模式") : tr("专注画布")}
            aria-label={focused ? tr("退出专注模式") : tr("专注画布")}
            onClick={() => (focused ? leaveFocus() : setFocused(true))}
          >
            {focused ? <Minimize /> : <Maximize />}
          </button>
        </header>
        <div className="rail" role="toolbar" aria-label={tr("工作台工具")}>
          {nav.map(({ name, icon: Icon, extra, short }) => (
            <button key={name} aria-label={tr(name)} title={tr(name)} onClick={() => openPanel(name)}>
              <Icon />
              <span>{tr(short ?? name)}</span>
              {extra}
            </button>
          ))}
          <div className="spacer" />
          <button
            aria-label={tr("使用指南")}
            title={tr("使用指南")}
            onClick={() => openPanel("使用指南")}
          >
            <CircleHelp />
          </button>
        </div>
        <div className={tuningOpen ? "studio tuning-open" : "studio"}>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={tr("调整 Agent 宽度")}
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
            onPointerUp={(e) => {
              const width = e.currentTarget.parentElement!.getBoundingClientRect().width
              resizeAgent(width)
            }}
            onDoubleClick={(e) => {
              resizeAgent()
              e.currentTarget.closest("main")?.style.removeProperty("--agent-width")
            }}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
                e.preventDefault()
                e.currentTarget
                  .closest("main")
                  ?.style.setProperty(
                    "--agent-width",
                    e.currentTarget.parentElement!.getBoundingClientRect().width +
                      (e.key === "ArrowLeft" ? -24 : 24) +
                      "px",
                  )
                resizeAgent(e.currentTarget.parentElement!.getBoundingClientRect().width)
              }
            }}
          />
          <div className="agent-bar">
            <span className="agent-icon">
              <BotMessageSquare size={18} />
            </span>
            <b>Agent</b>
            <button className="agent-mode cut" onClick={() => openPanel("设置")} title={tr("对话模型")}>
              <span className="cut">{status?.model || tr("本地模式")}</span>
              <ChevronDown size={12} />
            </button>
            <div className="spacer" />
            <button
              className="tuning-switch"
              aria-label={tr("工作流调参")}
              aria-pressed={tuningOpen}
              title={tuningOpen ? tr("返回对话") : tr("批量调整工作流参数")}
              disabled={busy || (!tuningOpen && (canvasDirty || options.mode === "inspect"))}
              onClick={() => {
                if (tuningOpen) return closeTuning()
                seq.current++
                setTuning(model.graph)
              }}
            >
              <SlidersHorizontal size={15} />
              {tr("调参")}
            </button>
            <button
              className="icon"
              aria-label={tr("历史对话")}
              title={tr("历史对话")}
              onClick={() => openPanel("搜索对话")}
            >
              <History />
            </button>
            <button
              className="icon"
              aria-label={tr("新建对话")}
              title={tr("新建对话")}
              onClick={() => reset()}
            >
              <SquarePen />
            </button>
          </div>
          {tuningOpen && (
            <Tuning
              graph={model.graph}
              selected={activeNode}
              busy={busy}
              blocked={canvasDirty || options.mode === "inspect"}
              pending={markTuning}
              focus={(id) => {
                nodeSelected(id)
                locate(id)
              }}
              apply={(command) => void send(false, command, false, true)}
              close={closeTuning}
            />
          )}
          {welcome ? (
            <Starter
              sample={starter}
              edit={editNode}
              select={selectExample}
              choose={choose}
              check={() => void send(true)}
              browse={() => openPanel("创作灵感")}
            />
          ) : (
            <div
              className="feed"
              ref={feed}
              onScroll={({ currentTarget: el }) => {
                follow(el.scrollHeight - el.scrollTop - el.clientHeight < 48)
              }}
            >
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
                            aria-label={tr("复制回复")}
                            title={tr("复制回复")}
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(m.text)
                                notify(tr("已复制回复"))
                              } catch {
                                notify(tr("复制失败，请选中文字后复制"))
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
                      instructionLabel(m.text)
                    )}
                  </article>
                ))}
                {waiting && (
                  <>
                    <article className="user">{instructionLabel(waiting)}</article>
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
                {proposal && proposal.session === chat && !waiting && (
                  <div className="command-proposal">
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => {
                        propose(undefined)
                        void control(proposal.action).catch(fail)
                      }}
                    >
                      <span className="cut">
                        {proposal.action.name === "run" && proposal.action.arg?.includes(",")
                          ? tr("确认对照范围")
                          : tr(controls[proposal.action.name])}{" "}
                        {proposal.action.arg}
                      </span>
                      <ChevronRight size={14} />
                    </button>
                    <button className="secondary" onClick={() => propose(undefined)}>
                      {tr("忽略")}
                    </button>
                  </div>
                )}
                {!!chat?.revision && !waiting && (
                  <div className="result">
                    <button className="open-graph" onClick={() => goCanvas()}>
                      <Workflow />
                      <span>
                        {tr("工作流 v")}
                        {chat.revision}
                        <small>
                          {Object.keys(chat.graph).length} {tr("个节点")}
                        </small>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                    <Changes
                      key={chat.id + ":" + chat.revision}
                      id={chat.id}
                      revision={chat.revision}
                      graph={chat.graph}
                      restore={
                        options.mode === "agent" ? (command) => void send(false, command) : undefined
                      }
                      disabled={busy || dirty}
                      locate={locate}
                      runChanged={options.mode === "agent" ? () => reviewRun("changed") : undefined}
                    />
                    <div className="result-actions">
                      <button disabled={busy} onClick={() => send(true)}>
                        <ScanSearch size={15} />
                        {tr("检查工作流")}
                      </button>
                      <button onClick={() => download(chat.title, chat.graph)}>
                        <Download size={15} />
                        {tr("导出")}
                      </button>
                      <button
                        className="primary"
                        disabled={
                          busy || current.some((j) => j.revision === chat.revision && activeJob(j))
                        }
                        onClick={confirmRun}
                      >
                        <Play size={14} />
                        {tr("运行工作流")}
                      </button>
                    </div>
                  </div>
                )}
                {!!current.length && (
                  <JobList
                    feedRevision={model.revision}
                    jobs={current.toReversed()}
                    cancel={cancel}
                    inspect={inspectVersion}
                  />
                )}
              </div>
            </div>
          )}
          <div className="column dock">
            {!following && !welcome && (
              <button
                className="jump-latest"
                aria-label={tr("回到最新消息")}
                title={tr("回到最新消息")}
                onClick={latest}
              >
                <ArrowDown size={16} />
              </button>
            )}
            <Composer
              uploadPicker={uploadPicker}
              input={input}
              text={text}
              setText={setText}
              options={draftOptions}
              change={setOptions}
              compare={(id) => reviewSampling({ id, compare: true, values: {} })}
              send={(instruction) => void send(false, instruction)}
              busy={busy}
              stop={() => cancelTurn.current?.abort()}
              online={online}
              hasGraph={!!chat?.revision}
              graph={model.graph}
              selected={activeNode}
              editRequest={activeNode && selection?.edit ? selection : undefined}
              selectNode={(id) => {
                nodeSelected(id)
                if (id && !mobile()) controlRef.current?.control({ name: "focus", arg: id })
              }}
              dirty={dirty}
              notify={notify}
              upload={upload}
            />
          </div>
        </div>
        <div className="right-pane">
          {!native && (
            <div className="editor">
              <Suspense fallback={<span className="toast">{tr("加载画布中…")}</span>}>
                <Canvas
                  controlRef={controlRef}
                  key={model.id + ":" + model.revision}
                  chat={model}
                  selectedNode={activeNode}
                  preview={
                    !model.revision ? { cover: starter.idea } : output ? { job: output } : undefined
                  }
                  online={online}
                  models={models ?? []}
                  save={save}
                  notify={notify}
                  editNode={editNode}
                  nodeSelected={nodeSelected}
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
              cover={!model.revision && !draft ? starter.idea : undefined}
              selected={activeNode}
              exitFocus={() => {
                if (focused) leaveFocus()
              }}
              commands={() => void control({ name: "native" }).catch(fail)}
              controlRef={controlRef}
              onCommands={(entries, query) => {
                register({ entries, query })
                openPanel("原生命令")
              }}
              model={model}
              nodeSelected={nodeSelected}
              editNode={editNode}
              preview={draft}
              locked={busy}
              dirty={nativeDirty}
              changed={setNativeDirty}
              branch={(output) => reviewBranch({ output, side: "positive", text: "" })}
              queued={queued}
              run={confirmRun}
              versions={() =>
                model.revision
                  ? inspectVersion({ session: model.id, revision: model.revision })
                  : notify(tr("请先保存工作流"))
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
        <Modal
          large={art || panel === "创作灵感"}
          title={tr(panel)}
          close={busy && (panel === "分支提示词" || panel === "修复连线") ? undefined : close}
        >
          {panel === "全部指令" && (
            <Commands
              choose={(command, example) => {
                close()
                if (example) {
                  if (text && !confirm(tr("用指令示例替换输入框中的草稿？"))) return
                  setText(command)
                  requestAnimationFrame(focusPrompt)
                } else void send(false, command)
              }}
            />
          )}
          {panel === "原生命令" && registry && (
            <Commands
              native={registry.entries}
              query={registry.query}
              choose={(id) => {
                if (!native || busy || dirty || options.mode === "inspect")
                  return notify(tr("请先保存画布并确认可操作"))
                if (
                  !confirm(
                    tr("将在原生画布执行 ") +
                      id +
                      tr("。命令可能修改工作流、文件或运行任务，请确认来源和作用。"),
                  )
                )
                  return
                goCanvas()
                controlRef.current?.control({ name: "execute", arg: id })
              }}
            />
          )}
          {panel === "修复连线" && chat && (
            <RepairReview
              key={chat.id + ":" + chat.revision}
              chat={chat}
              blocked={busy || dirty}
              readonly={options.mode === "inspect"}
              locate={(id) => {
                close()
                locate(id)
              }}
              apply={async (choices) => {
                setBusy(true)
                seq.current++
                try {
                  const result = await api<Session>("/sessions/" + chat.id + "/repairs", "POST", {
                    revision: chat.revision,
                    choices,
                    language: lang,
                  })
                  setChat(result)
                  propose(undefined)
                  close()
                  refresh().catch(fail)
                } finally {
                  setBusy(false)
                }
              }}
            />
          )}
          {panel === "分支提示词" && branch && (
            <BranchPrompt
              graph={branch.graph}
              edit={branch.edit}
              disabled={busy || dirty || branch.graph !== model.graph || options.mode !== "agent"}
              error={branchError}
              apply={(command) => {
                setBranchError("")
                void send(false, command, branch.typed)
              }}
            />
          )}
          {panel === "采样对照" && sampling && (
            <SamplingReview
              graph={sampling.graph}
              request={sampling.request}
              disabled={busy || dirty || sampling.graph !== model.graph || options.mode !== "agent"}
              apply={(command) => {
                close()
                void send(false, command, sampling.typed)
              }}
            />
          )}
          {["搜索对话", "工作流库"].includes(panel) && (
            <>
              <div className="row">
                <input
                  autoFocus
                  placeholder={panel === "工作流库" ? tr("查找工作流") : tr("搜索对话标题")}
                  value={search}
                  onChange={(e) => query(e.target.value)}
                />
                {panel === "工作流库" && (
                  <button className="secondary" onClick={() => file.current?.click()}>
                    <FileJson size={15} />
                    {tr("导入")}
                  </button>
                )}
              </div>
              <div className="versions">
                {filtered.map((s) => (
                  <button key={s.id} onClick={() => open(s.id, panel === "工作流库")}>
                    <span className="cut">{instructionLabel(s.title)}</span>
                    <small>{s.revision ? "v" + s.revision : tr("对话")}</small>
                  </button>
                ))}
              </div>
              {!filtered.length && <Empty>{search ? tr("没有匹配的结果") : tr("还没有记录")}</Empty>}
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
                  if (chat?.id === s.id)
                    setChat((current) =>
                      current?.id === s.id ? { ...current, title: s.title } : current,
                    )
                  close()
                  await refresh()
                } catch (e) {
                  close()
                  fail(e)
                }
              }}
            >
              <label>
                {tr("对话标题")}
                <input name="title" defaultValue={target.title} maxLength={100} required />
              </label>
              <div className="row">
                <button
                  type="button"
                  className="bad"
                  onClick={async () => {
                    if (chat?.id === target.id && (busy || dirty)) {
                      close()
                      return notify(tr("请先完成当前操作"))
                    }
                    if (!window.confirm(tr("将删除此对话的所有版本及任务记录。确认删除？"))) return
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
                  {tr("删除对话")}
                </button>
                <div className="spacer" />
                <button className="primary">
                  <SquarePen size={16} />
                  {tr("保存")}
                </button>
              </div>
            </form>
          )}
          {(art || panel === "任务队列") && (
            <JobList
              jobs={jobs}
              open={open}
              inspect={inspectVersion}
              cancel={cancel}
              art={art}
              session={chat?.id}
            />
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
              {!online && <Engine status={status} refresh={checkStatus} retry={retryEngine} />}
              <RunReview
                key={chat.id + ":" + chat.revision}
                chat={chat}
                scope={scope}
                change={setScope}
                online={online}
                busy={busy || dirty}
                save={save}
                run={run}
                canvas={goCanvas}
                repair={() => void control({ name: "repair" }).catch(fail)}
                choose={choose}
                library={status?.resources ? () => openPanel("模型与节点") : undefined}
              />
            </>
          )}
          {(panel === "设置" || panel === "模型与节点") && (
            <>
              {panel === "设置" && (
                <div className="language-row">
                  <strong>{tr("语言")}</strong>
                  <LanguagePicker />
                </div>
              )}
              <Engine status={status} refresh={checkStatus} retry={retryEngine} />
              {panel === "模型与节点" && status?.resources ? (
                <Library
                  initial={resourceFilter}
                  nodes={nodes}
                  refresh={checkStatus}
                  restarted={setStatus}
                  notify={notify}
                  blocked={busy || dirty || !!active.length}
                />
              ) : (
                <>
                  <strong>
                    {tr("对话模型")} <span className="cut">{status?.model || tr("本地模式")}</span>
                    <ChevronDown size={12} />
                  </strong>
                  <p>
                    {tr(
                      "在 .env 中配置 LLM_BASE_URL、LLM_MODEL 和 LLM_API_KEY 后重启，即可使用大模型对话。",
                    )}
                  </p>
                  <strong>{tr("Checkpoint 模型")}</strong>
                  <p>
                    {!online
                      ? tr("内置引擎就绪后可查询已安装模型。")
                      : models?.length
                        ? models.join("、")
                        : tr("可在「模型与节点」中安装模型，或发送 /demo 测试出图。")}
                  </p>
                  {panel === "模型与节点" && online && nodes.length > 0 && (
                    <>
                      <strong>
                        {tr("已加载")} {nodes.length} {tr("个节点")}
                      </strong>
                      <input
                        placeholder={tr("查找节点名称")}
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
                  {tr("退出")}
                </button>
              )}
            </>
          )}
          {panel === "使用指南" && (
            <>
              <h4>{tr("开源与许可")}</h4>
              <p>
                {tr(
                  "ComfyUI-Agent 是独立社区项目，与 Comfy Org 无隶属关系。工作台包含经修改的 ComfyUI。 项目按 GPLv3 授权，允许在许可条件下修改和再分发，不提供担保。",
                )}
              </p>
              <div className="row">
                <a href="/notices.txt" target="_blank" rel="noopener noreferrer">
                  {tr("许可与改动声明")}
                </a>
                {import.meta.env.PROD && (
                  <a href="/dependencies.txt" target="_blank" rel="noopener noreferrer">
                    {tr("前端依赖许可")}
                  </a>
                )}
              </div>
              <h4>{tr("导入与编辑")}</h4>
              <p>
                {tr(
                  "使用输入框内的图片图标上传图片，或用文件图标导入 API 格式的工作流。点击节点编辑参数，拖动端口连线。保存后可在「版本」中恢复。",
                )}
              </p>
              <h4>{tr("对话与诊断")}</h4>
              <p>
                {tr(
                  "本地模式支持「调整为 768×1024，30 步」等指令。只想排查错误时，点击输入框内的「诊断」开启只读模式。",
                )}
              </p>
              <h4>{tr("采样对照")}</h4>
              <p>
                {tr(
                  "输入「对照 40 步」或用 @ 选中 K 采样器，打开「采样对照」。预览参数后可修改原节点，或增加一条独立出图的分支。任务完成后，在作品库点「滑动对比」。",
                )}
              </p>
              <h4>{tr("运行与结果")}</h4>
              <p>
                {tr(
                  "引擎就绪后，选择模型并确认运行。在「任务队列」查看进度，在「作品库」查看结果。输入 /demo 可创建无需模型的测试工作流。",
                )}
              </p>
            </>
          )}
        </Modal>
      )}
      {login && (
        <Modal title={tr("访问工作区")}>
          <LanguagePicker />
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
                setLoginError(tr("无法验证，请检查令牌与服务连接"))
              }
            }}
          >
            <label>
              {tr("访问令牌")}
              <input name="token" type="password" autoComplete="current-password" required />
            </label>
            {loginError && <p className="bad">{loginError}</p>}
            <button className="primary">{tr("进入工作区")}</button>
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
          {tr(t)}
        </span>
      ))}
    </div>
  )
}
createRoot(document.getElementById("root")!).render(<App />)
