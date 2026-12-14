import { useEffect, useRef, useState, type RefObject } from "react"
import {
  ArrowUp,
  ChevronDown,
  Check,
  FileJson,
  ImagePlus,
  Plus,
  ScanSearch,
  SlidersHorizontal,
  Workflow,
  Square,
  X,
  LoaderCircle,
} from "lucide-react"
import type { Options } from "../../shared/types"
import { api, errorText } from "./api"
import { Modal } from "./ui"

export const ratios: Record<string, [number, number]> = {
  "1:1": [1024, 1024],
  "3:2": [1152, 768],
  "4:3": [1152, 864],
  "3:4": [864, 1152],
  "16:9": [1280, 720],
  "9:16": [720, 1280],
}
interface Props {
  welcome: boolean
  input: RefObject<HTMLTextAreaElement | null>
  text: string
  setText: (v: string) => void
  busy: boolean
  options: Options
  change: (v: Options) => void
  send: () => void
  stop: () => void
  upload: (f: File) => void
  notify: (s: string) => void
  online: boolean
  hasGraph: boolean
}
export function Composer({
  welcome,
  input,
  text,
  setText,
  busy,
  options: o,
  change,
  send,
  stop,
  upload,
  notify,
  online,
  hasGraph,
}: Props) {
  const [dragging, drag] = useState(false)
  const [menu, set] = useState("")
  const [file, setFile] = useState<File>()
  const [loading, setLoading] = useState(false)
  const [models, setModels] = useState<string[]>([])
  const picker = useRef<HTMLInputElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const ratio =
    Object.keys(ratios).find((r) => ratios[r][0] === o.width && ratios[r][1] === o.height) ||
    (o.width && o.height ? o.width + "×" + o.height : hasGraph ? "原比例" : "1:1")
  const inspect = o.mode === "inspect"
  useEffect(() => {
    if (!menu) return
    if (menu === "参数" && online)
      api<string[]>("/models")
        .then(setModels)
        .catch((e) => notify(errorText(e)))
    function hide(e: MouseEvent) {
      if (!wrap.current?.contains(e.target as Node)) set("")
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") set("")
    }
    document.addEventListener("mousedown", hide)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("mousedown", hide)
      document.removeEventListener("keydown", escape)
    }
  }, [menu, online])
  function toggle(name: string) {
    set(menu === name ? "" : name)
  }
  function select(v: Partial<Options>) {
    change({ ...o, ...v })
    set("")
    input.current?.focus()
  }
  function pick(accept: string) {
    const el = picker.current!
    el.accept = accept
    el.click()
    set("")
  }
  async function attach(f: File) {
    if (f.name.toLowerCase().endsWith(".json")) {
      upload(f)
      return
    }
    if (f.size > 12 * 1024 * 1024) return notify("图片大小不能超过 12 MB")
    setLoading(true)
    try {
      const data = await api<{ image: string }>("/images", "POST", f)
      setFile(f)
      select({ ...data, mode: "agent" })
    } catch (e) {
      notify(errorText(e))
    } finally {
      setLoading(false)
    }
  }
  return (
    <>
      <div
        className={"compose" + (dragging ? " dragging" : "")}
        onDragEnter={() => drag(true)}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) drag(false)
        }}
        ref={wrap}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          drag(false)
          if (!busy && !loading && e.dataTransfer.files[0]) void attach(e.dataTransfer.files[0])
        }}
      >
        <input
          type="file"
          hidden
          ref={picker}
          onChange={(e) => {
            if (e.target.files?.[0]) void attach(e.target.files[0])
            e.target.value = ""
          }}
        />
        {o.image && (
          <button className="attach" onClick={() => select({ image: undefined })}>
            <ImagePlus size={15} />
            {file?.name || "已上传图片"}
            <X size={14} />
          </button>
        )}
        <textarea
          aria-label="创作描述"
          placeholder={inspect ? "输入报错信息或节点问题…" : "输入画面描述或修改指令…"}
          ref={input}
          value={text}
          maxLength={12000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (!e.nativeEvent.isComposing && e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              if (!loading && !busy) send()
            }
          }}
        />
        <div className="tools">
          <div className="relative">
            <button
              className="icon add"
              aria-label="添加附件"
              disabled={busy || loading}
              onClick={() => toggle("add")}
            >
              {loading ? <LoaderCircle className="spin" /> : <Plus />}
            </button>
            {menu === "add" && (
              <div className="popover">
                <button onClick={() => pick("image/png,image/webp,image/jpeg")}>
                  <ImagePlus />
                  上传图片
                </button>
                <button onClick={() => pick(".json")}>
                  <FileJson />
                  导入工作流
                </button>
              </div>
            )}
          </div>
          <div className="divider" />
          <div className="relative">
            <button className="choice mode" onClick={() => toggle("mode")}>
              {inspect ? <ScanSearch /> : <Workflow />}
              {inspect ? "诊断" : "Agent"}
              <ChevronDown />
            </button>
            {menu === "mode" && (
              <div className="popover">
                <button onClick={() => select({ mode: "agent" })}>
                  <Workflow />
                  Agent 创作
                </button>
                <button onClick={() => select({ mode: "inspect" })}>
                  <ScanSearch />
                  只读诊断
                </button>
              </div>
            )}
          </div>
          {!inspect && (
            <div className="relative">
              <button className="choice" onClick={() => toggle("ratio")}>
                <i style={{ aspectRatio: o.width && o.height ? o.width / o.height : 1 }} />
                {ratio}
                <ChevronDown />
              </button>
              {menu === "ratio" && (
                <div className="popover ratios">
                  {[...(hasGraph ? ["原比例"] : []), ...Object.keys(ratios)].map((r) => (
                    <button
                      key={r}
                      onClick={() => select({ width: ratios[r]?.[0], height: ratios[r]?.[1] })}
                    >
                      {r}
                      {ratio === r && <Check />}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="spacer" />
          <button
            className="icon params"
            title="生成参数"
            aria-label="生成参数"
            onClick={() => toggle("参数")}
          >
            <SlidersHorizontal />
            <span>参数</span>
          </button>
          <button
            className="send"
            aria-label={busy ? "停止" : "发送"}
            disabled={loading || (!busy && !text.trim())}
            onClick={() => (busy ? stop() : send())}
          >
            {busy ? <Square fill="currentColor" size={15} /> : <ArrowUp size={22} strokeWidth={2.3} />}
          </button>
        </div>
        {menu === "参数" && (
          <Modal title="生成参数" close={() => set("")}>
            <form
              className="fields"
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                const number = (key: string) => (data.get(key) ? Number(data.get(key)) : undefined)
                select({
                  steps: number("steps"),
                  seed: number("seed"),
                  cfg: number("cfg"),
                  checkpoint: String(data.get("checkpoint") || "").trim() || undefined,
                  negative: String(data.get("negative") || "") || undefined,
                })
              }}
            >
              <label>
                Checkpoint 模型
                <input
                  list="models"
                  placeholder="使用服务默认模型"
                  name="checkpoint"
                  defaultValue={o.checkpoint}
                />
                <datalist id="models">
                  {models.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </datalist>
              </label>
              <div className="split">
                <label>
                  采样步数
                  <input
                    name="steps"
                    type="number"
                    min="1"
                    max="150"
                    defaultValue={o.steps}
                    placeholder="24"
                  />
                </label>
                <label>
                  CFG
                  <input
                    name="cfg"
                    type="number"
                    step="0.1"
                    min="0"
                    max="30"
                    defaultValue={o.cfg}
                    placeholder="7"
                  />
                </label>
              </div>
              <label>
                随机种子
                <input
                  name="seed"
                  type="number"
                  min="0"
                  max={Number.MAX_SAFE_INTEGER}
                  defaultValue={o.seed}
                  placeholder="自动"
                />
              </label>
              <label>
                负向提示词
                <textarea
                  name="negative"
                  maxLength={3000}
                  defaultValue={o.negative}
                  placeholder="不希望出现在画面中的内容"
                />
              </label>
              <p className="dim">
                将在下一次发送创作指令时使用。要修改已有工作流，可在对话中发送「应用参数」。
              </p>
              <button className="primary">保存参数</button>
            </form>
          </Modal>
        )}
      </div>
      {welcome && (
        <div className="shortcuts">
          <button disabled={busy || loading} onClick={() => pick("image/png,image/webp,image/jpeg")}>
            <ImagePlus />
            上传图片
          </button>
          <button disabled={busy || loading} onClick={() => pick(".json")}>
            <FileJson />
            导入工作流
          </button>
          <button aria-pressed={inspect} onClick={() => select({ mode: inspect ? "agent" : "inspect" })}>
            <ScanSearch />
            只读诊断
          </button>
        </div>
      )}
    </>
  )
}
