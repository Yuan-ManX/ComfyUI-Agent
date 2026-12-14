import { useState, useEffect } from "react"
import { X, Link2, Plus, Trash2 } from "lucide-react"
import { isLink, type Graph } from "../../shared/types"
import { api, errorText } from "./api"

type Spec = [string | string[], { default?: unknown; min?: number; options?: string[] }?]
type Definition = { input: { required?: Record<string, Spec> }; output?: string[] }
type Dict = Partial<Record<string, Definition>>
const choices = (spec?: Spec) => (Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options)
function initial(spec: Spec) {
  const [type, rules] = spec
  const first = rules?.default ?? choices(spec)?.[0]
  if (first !== undefined) return first
  if (type === "INT" || type === "FLOAT") return Math.max(0, rules?.min || 0)
  if (type === "BOOLEAN") return false
  if (type === "STRING" || type === "COMBO" || Array.isArray(type)) return ""
  return null
}
export function NodeEditor({
  graph,
  selected,
  models,
  online,
  change,
  ask,
  report,
  startAdding,
  dismiss,
}: {
  graph: Graph
  selected: string
  models: string[]
  online: boolean
  change: (g: Graph, id: string) => void
  ask: (prompt: string) => void
  report: (text: string) => void
  startAdding: boolean
  dismiss: () => void
}) {
  const [list, setList] = useState<string[]>([])
  const [defs, setDefs] = useState<Dict>({})
  const [editing, edit] = useState("")
  const [adding, add] = useState(false)
  const [name, setName] = useState("")
  const node = graph[selected]
  useEffect(() => {
    if (startAdding) void open()
  }, [])
  useEffect(() => {
    if (!online || !node) return
    const type = node.class_type
    api<Definition>("/nodes?name=" + encodeURIComponent(type))
      .then((def) => setDefs((d) => ({ ...d, [type]: def })))
      .catch(() => {})
  }, [online, node?.class_type])
  const basics: Record<string, Record<string, unknown>> = {
    EmptyImage: { width: 512, height: 512, batch_size: 1, color: 0 },
    ImageInvert: { image: null },
    PreviewImage: { images: null },
    SaveImage: { images: null, filename_prefix: "ComfyUI-Agent" },
    LoadImage: { image: "" },
    CLIPTextEncode: { text: "", clip: null },
    VAEDecode: { samples: null, vae: null },
    VAEEncode: { pixels: null, vae: null },
    CheckpointLoaderSimple: { ckpt_name: "" },
    EmptyLatentImage: { width: 1024, height: 1024, batch_size: 1 },
    KSampler: {
      model: null,
      positive: null,
      negative: null,
      latent_image: null,
      steps: 24,
      seed: 42,
      cfg: 7,
      sampler_name: "euler",
      scheduler: "normal",
      denoise: 1,
    },
  }
  async function open() {
    if (!online) {
      setList(Object.keys(basics))
      add(true)
      return
    }
    add(true)
    try {
      if (!list.length) setList(await api<string[]>("/nodes"))
    } catch (e) {
      report(errorText(e))
    }
  }
  async function insert() {
    try {
      const type = name.trim()
      if (!list.includes(type)) throw Error("请从已加载的节点类型中选择")
      const def: Definition = online
        ? await api<Definition>("/nodes?name=" + encodeURIComponent(type))
        : { input: {} }
      let id = 1
      while (Object.hasOwn(graph, id)) id++
      const inputs = !online
        ? structuredClone(basics[type])
        : Object.fromEntries(Object.entries(def.input.required || {}).map(([k, v]) => [k, initial(v)]))
      setDefs({ ...defs, [type]: def })
      add(false)
      setName("")
      change({ ...graph, [id]: { class_type: type, inputs } }, String(id))
    } catch (e) {
      report(errorText(e))
    }
  }
  function remove() {
    const copy = structuredClone(graph)
    delete copy[selected]
    for (const n of Object.values(copy))
      for (const [k, v] of Object.entries(n.inputs)) {
        if (isLink(v) && v[0] === selected) n.inputs[k] = null
      }
    change(copy, Object.keys(copy)[0])
  }
  async function link(field: string) {
    edit(editing === field ? "" : field)
    if (!online || editing === field) return
    const types = Array.from(new Set(Object.values(graph).map((n) => n.class_type)))
      .filter((t) => !Object.hasOwn(defs, t))
      .slice(0, 30)
    const entries = await Promise.all(
      types.map(
        async (t) =>
          [
            t,
            await api<Definition>("/nodes?name=" + encodeURIComponent(t)).catch(() => undefined),
          ] as const,
      ),
    )
    setDefs((d) => ({ ...d, ...Object.fromEntries(entries.filter(([, v]) => v)) }))
  }
  return (
    <div className="inspector fields">
      <div className="row">
        <strong>{adding ? "节点库" : "节点参数"}</strong>
        <div className="spacer" />
        <button className="icon" aria-label="关闭参数" onClick={dismiss}>
          <X />
        </button>
      </div>
      {
        <button className="secondary" onClick={() => (adding ? add(false) : open())}>
          <Plus size={15} />
          {adding ? "收起节点库" : "打开节点库"}
        </button>
      }
      {adding && (
        <div className="fields">
          <input
            placeholder="输入节点名称"
            list="types"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <datalist id="types">
            {list
              .filter((s) => s.toLowerCase().includes(name.toLowerCase()))
              .slice(0, 80)
              .map((n) => (
                <option key={n}>{n}</option>
              ))}
          </datalist>
          <button className="primary" onClick={insert}>
            插入节点
          </button>
        </div>
      )}
      {!adding && node && (
        <div className="fields" key={selected}>
          <div className="row">
            <strong>
              #{selected} · {node.class_type}
            </strong>
            <div className="spacer" />
            <button
              aria-label="移除节点"
              className="icon"
              disabled={Object.keys(graph).length <= 1}
              onClick={remove}
            >
              <Trash2 />
            </button>
          </div>
          <button
            className="secondary"
            onClick={() => {
              const field =
                Object.keys(node.inputs).find((k) => k === "steps") ||
                Object.keys(node.inputs).find((k) => !isLink(node.inputs[k])) ||
                Object.keys(node.inputs)[0]
              ask(
                "/set " +
                  selected +
                  " " +
                  (field ? field + " " + JSON.stringify(node.inputs[field]) : ""),
              )
            }}
          >
            交给 Agent 修改
          </button>
          {Object.entries(node.inputs).map(([name, value]) => {
            const update = (v: unknown) => {
              change(
                { ...graph, [selected]: { ...node, inputs: { ...node.inputs, [name]: v } } },
                selected,
              )
            }
            const spec = defs[node.class_type]?.input.required?.[name]
            const key = selected + "." + name
            const choicesForInput = name === "ckpt_name" ? models : choices(spec)
            return (
              <div className="port" key={key}>
                <button title="编辑输入连接" onClick={() => link(key)}>
                  {name}
                  <Link2 size={14} />
                </button>
                {editing === key ? (
                  <form
                    className="fields"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const data = new FormData(e.currentTarget)
                      update([String(data.get("source")), Number(data.get("port"))])
                      edit("")
                    }}
                  >
                    <select
                      aria-label="来源节点"
                      name="source"
                      required
                      defaultValue={isLink(value) ? value[0] : ""}
                    >
                      <option value="">选择来源节点</option>
                      {Object.entries(graph)
                        .filter(([id]) => id !== selected)
                        .map(([id, n]) => (
                          <option value={id} key={id}>
                            #{id} · {n.class_type} {defs[n.class_type]?.output?.join(" / ")}
                          </option>
                        ))}
                    </select>
                    <label>
                      输出序号（从 0 开始）
                      <input
                        type="number"
                        min={0}
                        name="port"
                        defaultValue={isLink(value) ? value[1] : 0}
                        required
                      />
                    </label>
                    <button className="secondary">连接</button>
                    {isLink(value) && (
                      <button
                        type="button"
                        onClick={() => {
                          update(spec ? initial(spec) : null)
                          edit("")
                        }}
                      >
                        断开连接
                      </button>
                    )}
                  </form>
                ) : isLink(value) ? (
                  <button onClick={() => link(key)}>
                    来自 #{value[0]} · 输出 {value[1]}
                  </button>
                ) : value === null ? (
                  <button className="accent" onClick={() => link(key)}>
                    请选择来源节点
                  </button>
                ) : typeof value === "number" ? (
                  <input
                    type="number"
                    aria-label={name}
                    value={value}
                    step="any"
                    onChange={(e) => {
                      if (e.target.value !== "") update(e.target.valueAsNumber)
                    }}
                    onBlur={(e) => {
                      e.target.value = String(value)
                    }}
                  />
                ) : typeof value === "boolean" ? (
                  <input
                    type="checkbox"
                    aria-label={name}
                    checked={value}
                    onChange={(e) => update(e.target.checked)}
                  />
                ) : typeof value === "string" ? (
                  name === "text" ? (
                    <textarea aria-label={name} value={value} onChange={(e) => update(e.target.value)} />
                  ) : (
                    <input
                      aria-label={name}
                      list={"choices-" + key}
                      value={value}
                      onChange={(e) => update(e.target.value)}
                    />
                  )
                ) : (
                  <small>{JSON.stringify(value)} · 请使用 JSON 编辑</small>
                )}
                {choicesForInput && (
                  <datalist id={"choices-" + key}>
                    {choicesForInput.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </datalist>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
