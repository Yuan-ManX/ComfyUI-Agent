import { tr, nodeLabel } from "./i18n.ts"
import { useEffect, useRef, useState, type RefObject } from "react"
import {
  AtSign,
  ArrowLeftRight,
  Dices,
  GitFork,
  Cable,
  Play,
  Terminal,
  ArrowUp,
  ChevronDown,
  Check,
  FileJson,
  ImagePlus,
  ScanSearch,
  SlidersHorizontal,
  Square,
  X,
  LoaderCircle,
} from "lucide-react"
import { traceImpact } from "../../shared/impact"
import { isImageOutput } from "../../shared/branches"
import { editableFields, fieldLabel } from "./workflow-tools"
import type { Graph, Options } from "../../shared/types"
import { api, errorText } from "./api"
import { NodeList, Connections } from "./node-list"
import { commandRows } from "./commands"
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
  uploadPicker: RefObject<(() => void) | null>
  input: RefObject<HTMLTextAreaElement | null>
  text: string
  setText: (v: string) => void
  busy: boolean
  options: Options
  change: (v: Options) => void
  compare: (id: string) => void
  send: (instruction?: string) => void
  stop: () => void
  upload: (f: File) => void
  notify: (s: string) => void
  online: boolean
  hasGraph: boolean
  graph: Graph
  selected: string
  editRequest?: { id: string; field?: string }
  selectNode: (id: string) => void
  dirty: boolean
}
export function Composer({
  uploadPicker,
  input,
  text,
  setText,
  busy,
  options: o,
  change,
  send,
  compare,
  stop,
  upload,
  notify,
  online,
  hasGraph,
  graph,
  selected,
  editRequest,
  selectNode,
  dirty,
}: Props) {
  const [dragging, drag] = useState(false)
  const [menu, set] = useState("")
  const [highlight, setHighlight] = useState(0)
  const matches =
    menu === "complete" && /^\/[a-z]*$/i.test(text)
      ? commandRows()
          .filter((row) => row.text.startsWith(text.toLowerCase()))
          .slice(0, 5)
      : []
  function complete(index: number) {
    if (!matches[index]) return
    setText(matches[index].text)
    set("")
    input.current?.focus()
  }
  const [file, setFile] = useState<File>()
  const [loading, setLoading] = useState(false)
  const [models, setModels] = useState<string[]>([])
  const picker = useRef<HTMLInputElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const ratio =
    Object.keys(ratios).find((r) => ratios[r][0] === o.width && ratios[r][1] === o.height) ||
    (o.width && o.height ? o.width + "×" + o.height : hasGraph ? tr("原比例") : "1:1")
  const inspect = o.mode === "inspect"
  useEffect(() => {
    if (!menu) return
    if (menu === "settings" && online)
      api<string[]>("/models")
        .then(setModels)
        .catch((e) => notify(errorText(e)))
    function hide(e: MouseEvent) {
      if (!wrap.current?.contains(e.target as Node)) set("")
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) {
        set("")
        input.current?.focus({ preventScroll: true })
      }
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
  const target = !inspect && selected && graph[selected]
  const field = menu.startsWith("edit:") ? menu.slice(5) : ""
  const impact =
    target && (menu === "field" || menu === "impact") ? traceImpact(graph, [selected]) : null
  const quick = target ? editableFields(target).slice(0, 3) : []
  const initial = target ? target.inputs[field] : null
  const numeric = typeof initial === "number"
  const paired =
    target &&
    (field === "width" || field === "height") &&
    typeof target.inputs.width === "number" &&
    typeof target.inputs.height === "number"
  useEffect(() => {
    if (editRequest) set(editRequest.field ? "edit:" + editRequest.field : "field")
    else if (menu.startsWith("edit:")) set("")
  }, [selected, graph, editRequest])
  function editField(name: string) {
    if (!target || dirty || busy) return
    if (/\s/.test(selected)) return notify(tr("节点编号含空白字符，请在画布中修改"))
    set("edit:" + name)
  }
  function pick(accept: string) {
    const el = picker.current!
    el.accept = accept
    el.click()
    set("")
  }
  useEffect(() => {
    uploadPicker.current = () => pick("image/png,image/webp,image/jpeg")
    return () => {
      uploadPicker.current = null
    }
  }, [uploadPicker])
  async function attach(f: File) {
    if (f.name.toLowerCase().endsWith(".json")) {
      upload(f)
      return
    }
    if (f.size > 12 * 1024 * 1024) return notify(tr("图片大小不能超过 12 MB"))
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
    <div
      data-drop={tr("松开以上传图片或导入工作流")}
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
      {!inspect && (
        <div className={"node-context" + (target ? " has-node" : "")}>
          <button
            aria-label={tr("选择工作流节点")}
            aria-expanded={menu === "node"}
            disabled={busy || dirty || inspect}
            onClick={() => toggle("node")}
          >
            <AtSign size={14} />
            <span className="cut">
              {target
                ? "#" + selected + " " + nodeLabel(target._meta?.title || target.class_type)
                : tr("选择节点")}
            </span>
            <ChevronDown size={13} />
          </button>
          {target && (
            <>
              <button
                className="field-select"
                disabled={busy || dirty || inspect}
                onClick={() => toggle("field")}
                aria-expanded={menu === "field"}
              >
                {tr("修改参数")}
              </button>
              <button
                aria-label={tr("取消节点选择")}
                onClick={() => {
                  set("")
                  selectNode("")
                }}
              >
                <X size={14} />
              </button>
            </>
          )}
          {!target && (
            <>
              <small>
                {Object.keys(graph).length} {tr("个节点")}
              </small>
              <button disabled={busy} title={tr("全部指令")} onClick={() => send("/commands")}>
                <Terminal size={14} />
                {tr("指令")}
              </button>
            </>
          )}
        </div>
      )}
      {target && !dirty && (
        <div className="node-shortcuts">
          <button onClick={() => toggle("links")} aria-expanded={menu === "links"} disabled={busy}>
            <Cable size={14} />
            {tr("连线")}
          </button>
          {isImageOutput(selected, target.class_type) && (
            <button
              disabled={busy}
              onClick={() => {
                set("")
                send("/run " + selected)
              }}
            >
              <Play size={14} />
              {tr("只运行此输出")}
            </button>
          )}
          {quick.map((key) => (
            <button
              key={key}
              className="cut"
              disabled={busy}
              title={fieldLabel(key)}
              onClick={() => editField(key)}
            >
              <span className="cut">
                {key === "cfg" ? "CFG" : key === "steps" ? tr("步数") : fieldLabel(key)}
              </span>
              {typeof target.inputs[key] === "number" && (
                <b className="cut">{String(target.inputs[key])}</b>
              )}
            </button>
          ))}
        </div>
      )}
      {menu === "links" && target && !dirty && (
        <div className="node-menu">
          <Connections
            key={selected}
            graph={graph}
            selected={selected}
            pick={selectNode}
            disabled={busy}
          />
        </div>
      )}
      {field && target && editableFields(target).includes(field) && (
        <form
          className="node-menu parameter-edit"
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            if (paired) {
              const edits = ["width", "height"].flatMap((key) => {
                const value = Number(data.get(key))
                return target.inputs[key] === value ? [] : ["/set " + selected + " " + key + " " + value]
              })
              if (!edits.length) return set("")
              set("")
              send(edits.length === 1 ? edits[0] : "/batch " + JSON.stringify(edits))
              return
            }
            const raw = String(data.get("value") ?? "")
            const value = numeric ? Number(raw) : raw
            if (
              numeric &&
              (!Number.isFinite(Number(value)) || Math.abs(Number(value)) > Number.MAX_SAFE_INTEGER)
            )
              return notify(tr("请输入有效数字"))
            const command = "/set " + selected + " " + field + " " + JSON.stringify(value)
            if (command.length > 12000) return notify(tr("参数内容过长"))
            set("")
            send(command)
          }}
        >
          <label htmlFor="node-value">
            #{selected}　{paired ? tr("画面尺寸") : fieldLabel(field)}{" "}
            <small>{paired ? "px" : field}</small>
          </label>
          {paired ? (
            <SizeEdit
              key={selected + "-" + field}
              focus={field}
              width={Number(target.inputs.width)}
              height={Number(target.inputs.height)}
            />
          ) : numeric ? (
            <NumberEdit
              key={selected + field}
              field={field}
              initial={Number(initial)}
              color={field === "color" && target.class_type === "EmptyImage"}
            />
          ) : (
            <textarea
              autoFocus
              onFocus={(e) => e.target.select()}
              id="node-value"
              name="value"
              rows={3}
              defaultValue={String(initial)}
            />
          )}
          <div className="row">
            <button type="button" onClick={() => set("field")}>
              {tr("返回")}
            </button>
            <button type="submit" className="primary" disabled={busy || dirty || inspect}>
              {tr("应用到节点")}
            </button>
          </div>
        </form>
      )}
      {menu === "impact" && impact && (
        <div className="node-menu impact-menu">
          <button onClick={() => set("field")}>
            {tr("‹　返回 #")}
            {selected} {tr("参数")}
          </button>
          <strong>
            {tr("沿连线可到达")} {impact.downstream.length} {tr("个节点")}
          </strong>
          {impact.downstream.map((id) => (
            <button
              key={id}
              onClick={() => {
                selectNode(id)
                set("field")
              }}
            >
              <small>#{id}</small>
              <span className="cut">{graph[id].class_type}</span>
              <span>
                {impact.ends.includes(id)
                  ? tr("末端")
                  : impact.direct.includes(id)
                    ? tr("直接相连")
                    : tr("间接相连")}
              </span>
            </button>
          ))}
        </div>
      )}
      {(menu === "node" || (menu === "field" && target)) && (
        <div className="node-menu">
          {menu === "node" ? (
            <NodeList
              graph={graph}
              selected={selected}
              disabled={busy || dirty}
              search
              pick={(id) => {
                selectNode(id)
                set("field")
              }}
            />
          ) : (
            target && (
              <>
                <strong className="cut">
                  #{selected}　{nodeLabel(target._meta?.title || target.class_type)}
                </strong>
                {isImageOutput(selected, target.class_type) && !inspect && (
                  <button
                    disabled={busy || dirty}
                    className="sampling-link"
                    onClick={() => {
                      set("")
                      send("/branch " + selected)
                    }}
                  >
                    {tr("分支提示词")} <GitFork size={15} />
                  </button>
                )}
                {target.class_type === "KSampler" && (
                  <button
                    disabled={busy || dirty}
                    className="sampling-link"
                    onClick={() => {
                      set("")
                      compare(selected)
                    }}
                  >
                    {tr("采样对照")} <GitFork size={15} />
                  </button>
                )}
                {impact &&
                  (impact.downstream.length ? (
                    <button className="impact-link" onClick={() => set("impact")}>
                      {tr("查看影响范围")}{" "}
                      <span>
                        {impact.downstream.length} {tr("个下游节点")}
                      </span>
                      <ChevronDown size={13} />
                    </button>
                  ) : (
                    <p>{tr("没有下游节点")}</p>
                  ))}
                {!editableFields(target).length && <p>{tr("该节点的模型或连线请在画布中编辑。")}</p>}
                <div className="field-grid">
                  {editableFields(target).map((field) => (
                    <button key={field} onClick={() => editField(field)}>
                      <span>{fieldLabel(field)}</span> <small className="cut">{field}</small>
                      <span className="cut">
                        {typeof target.inputs[field] === "number"
                          ? String(target.inputs[field])
                          : tr("编辑")}
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )
          )}
        </div>
      )}
      {matches.length > 0 && (
        <div
          className="node-menu autocomplete"
          role="listbox"
          id="suggestions"
          aria-label={tr("指令补全")}
        >
          {matches.map(({ text: command, title }, index) => (
            <button
              key={command}
              role="option"
              id={"suggestion-" + index}
              aria-selected={highlight === index}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => complete(index)}
            >
              <Terminal size={14} />
              <span>{title}</span>
              <code className="cut">{command}</code>
            </button>
          ))}
        </div>
      )}
      {o.image && (
        <button className="attach" onClick={() => select({ image: undefined })}>
          <ImagePlus size={15} />
          {file?.name || tr("已上传图片")}
          <X size={14} />
        </button>
      )}
      <textarea
        aria-label={tr("创作描述")}
        aria-autocomplete="list"
        aria-controls={matches.length ? "suggestions" : undefined}
        aria-activedescendant={matches.length ? "suggestion-" + highlight : undefined}
        placeholder={inspect ? tr("输入报错信息或节点问题…") : tr("描述画面，@ 选节点，/ 查指令…")}
        ref={input}
        value={text}
        maxLength={12000}
        onChange={(e) => {
          const value = e.target.value
          setText(value === "@" && !dirty && !busy && !inspect ? "" : value)
          if (value === "@" && !dirty && !busy && !inspect) set("node")
          else if (/^\/[a-z]*$/i.test(value) && !busy) {
            setHighlight(0)
            set("complete")
          } else set("")
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (matches.length && ["ArrowUp", "ArrowDown", "Tab"].includes(e.key) && !e.shiftKey) {
            e.preventDefault()
            if (e.key === "Tab") complete(highlight)
            else
              setHighlight(
                (highlight + (e.key === "ArrowUp" ? -1 : 1) + matches.length) % matches.length,
              )
            return
          }
          if (e.key === "Enter" && !e.shiftKey) {
            if (matches.length && !matches.some((m) => m.text.split(" ")[0] === text.toLowerCase())) {
              e.preventDefault()
              complete(highlight)
              return
            }
            set("")
            e.preventDefault()
            if (!loading && !busy) send()
          }
        }}
      />
      <div className="tools">
        <button
          className="icon"
          title={tr("上传图片")}
          aria-label={tr("上传图片")}
          disabled={busy || loading}
          onClick={() => pick("image/png,image/webp,image/jpeg")}
        >
          {loading ? <LoaderCircle className="spin" /> : <ImagePlus />}
        </button>
        <button
          className="icon"
          title={tr("导入工作流")}
          aria-label={tr("导入工作流")}
          disabled={busy || loading}
          onClick={() => pick(".json")}
        >
          <FileJson />
        </button>
        <button
          className="mode"
          title={inspect ? tr("退出只读诊断") : tr("只读诊断")}
          aria-label={tr("只读诊断")}
          aria-pressed={inspect}
          onClick={() => select({ mode: inspect ? "agent" : "inspect" })}
        >
          <ScanSearch size={17} />
          <span>{inspect ? tr("只读诊断") : tr("诊断")}</span>
        </button>
        {!inspect && (
          <div className="relative">
            <button
              className="choice"
              aria-expanded={menu === "ratio"}
              title={tr("画幅比例 ") + ratio}
              onClick={() => toggle("ratio")}
            >
              <i style={{ aspectRatio: o.width && o.height ? o.width / o.height : 1 }} />
              <span className="cut">{ratio}</span>
              <ChevronDown />
            </button>
            {menu === "ratio" && (
              <div className="popover ratios">
                {[...(hasGraph ? [tr("原比例")] : []), ...Object.keys(ratios)].map((r) => (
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
          title={tr("生成参数")}
          aria-label={tr("生成参数")}
          onClick={() => toggle("settings")}
        >
          <SlidersHorizontal />
          <span>{tr("参数")}</span>
        </button>
        <button
          className="send"
          aria-label={busy ? tr("停止") : tr("发送")}
          disabled={loading || (!busy && !text.trim())}
          onClick={() => {
            set("")
            busy ? stop() : send()
          }}
        >
          {busy ? <Square fill="currentColor" size={15} /> : <ArrowUp size={22} strokeWidth={2.3} />}
        </button>
      </div>
      {menu === "settings" && (
        <Modal title={tr("生成参数")} close={() => set("")}>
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
              {tr("Checkpoint 模型")}
              <input
                list="models"
                placeholder={tr("使用已安装的默认模型")}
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
                {tr("采样步数")}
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
              {tr("随机种子")}
              <input
                name="seed"
                type="number"
                min="0"
                max={Number.MAX_SAFE_INTEGER}
                defaultValue={o.seed}
                placeholder={tr("自动")}
              />
            </label>
            <label>
              {tr("负向提示词")}
              <textarea
                name="negative"
                maxLength={3000}
                defaultValue={o.negative}
                placeholder={tr("不希望出现在画面中的内容")}
              />
            </label>
            <p className="dim">
              {tr("将在下一次发送创作指令时使用。要修改已有工作流，可在对话中发送「应用参数」。")}
            </p>
            <button className="primary">{tr("保存参数")}</button>
          </form>
        </Modal>
      )}
    </div>
  )
}

function SizeEdit({ width, height, focus }: { width: number; height: number; focus: string }) {
  const [size, resize] = useState([String(width), String(height)])
  return (
    <>
      <div className="size-edit">
        {["width", "height"].map((key, i) => (
          <label key={key}>
            {fieldLabel(key)}
            <input
              name={key}
              id={key === focus ? "node-value" : undefined}
              autoFocus={key === focus}
              type="number"
              min={1}
              max={Number.MAX_SAFE_INTEGER}
              step={1}
              required
              value={size[i]}
              onFocus={(e) => e.target.select()}
              onChange={(e) => resize(size.map((v, j) => (i === j ? e.target.value : v)))}
            />
          </label>
        ))}
        <button
          type="button"
          aria-label={tr("交换宽高")}
          title={tr("交换宽高")}
          onClick={() => resize([size[1], size[0]])}
        >
          <ArrowLeftRight size={16} />
        </button>
      </div>
      <div className="size-presets">
        {Object.entries(ratios).map(([name, [w, h]]) => (
          <button
            type="button"
            key={name}
            title={w + " × " + h}
            aria-pressed={+size[0] === w && +size[1] === h}
            onClick={() => resize([String(w), String(h)])}
          >
            <i style={{ width: Math.min(18, (18 * w) / h), height: Math.min(18, (18 * h) / w) }} />
            {name}
          </button>
        ))}
      </div>
      <div className="number-delta">
        <span>
          {width} × {height} → {size.join(" × ")}
        </span>
        <button
          type="button"
          disabled={+size[0] === width && +size[1] === height}
          onClick={() => resize([String(width), String(height)])}
        >
          {tr("还原")}
        </button>
      </div>
    </>
  )
}

function NumberEdit({ field, initial, color }: { field: string; initial: number; color: boolean }) {
  const [value, change] = useState(String(initial))
  const limits: Record<string, number[]> = {
    steps: [1, 150, 1],
    cfg: [0, 30, 0.1],
    denoise: [0, 1, 0.01],
    width: [64, 2048, 8],
    height: [64, 2048, 8],
    batch_size: [1, 16, 1],
  }
  const range = Object.hasOwn(limits, field) ? limits[field] : undefined
  return (
    <>
      <div className="number-edit">
        {color && (
          <input
            type="color"
            aria-label={tr("选择填充颜色")}
            value={
              "#" +
              Math.max(0, Math.min(0xffffff, Math.round(Number(value))))
                .toString(16)
                .padStart(6, "0")
            }
            onChange={(e) => change(String(parseInt(e.target.value.slice(1), 16)))}
          />
        )}
        {range && (
          <input
            type="range"
            aria-label={tr("滑动调整数值")}
            min={range[0]}
            max={Math.max(initial, range[1])}
            step={range[2]}
            value={value || 0}
            onChange={(e) => change(e.target.value)}
          />
        )}
        <input
          autoFocus
          onFocus={(e) => e.target.select()}
          type="number"
          id="node-value"
          name="value"
          step={["cfg", "denoise", "strength"].includes(field) ? "any" : 1}
          required
          min={color ? 0 : ["steps", "width", "height", "batch_size"].includes(field) ? 1 : undefined}
          max={color ? 0xffffff : undefined}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
        {["seed", "noise_seed"].includes(field) && (
          <button
            type="button"
            aria-label={tr("随机生成种子")}
            title={tr("随机生成种子")}
            onClick={() => change(String(crypto.getRandomValues(new Uint32Array(1))[0]))}
          >
            <Dices size={18} />
          </button>
        )}
      </div>
      <div className="number-delta">
        <span>
          {initial} → {value}
        </span>
        <button
          type="button"
          disabled={String(initial) === value}
          onClick={() => change(String(initial))}
        >
          {tr("还原")}
        </button>
      </div>
    </>
  )
}
