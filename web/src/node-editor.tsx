import { offlineNodes } from "../../shared/starter"
import { indexInputs } from "../../shared/graph"
import { tr } from "./i18n.ts"
import { useState, useEffect } from "react"
import { X, Link2, Plus, Trash2 } from "lucide-react"
import { withoutNode, isLink, type Graph } from "../../shared/types"
import { editableFields } from "./workflow-tools"
import { api, errorText } from "./api"

type Spec = [string | string[], { default?: unknown; min?: number; options?: string[] }?]
export type Definition = { input: { required?: Record<string, Spec> }; output?: string[] }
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
const basics = offlineNodes()

export function NodeEditor({
  graph,
  defs,
  loadDefinition,
  selected,
  models,
  online,
  change,
  editNode,
  report,
  startAdding,
  dismiss,
}: {
  graph: Graph
  defs: ReadonlyMap<string, Definition>
  loadDefinition: (type: string) => Promise<Definition>
  selected: string
  models: string[]
  online: boolean
  change: (g: Graph, id: string) => void
  editNode: (id: string) => void
  report: (text: string) => void
  startAdding: boolean
  dismiss: () => void
}) {
  const [list, setList] = useState<string[]>([])
  const [editing, edit] = useState("")
  const [adding, add] = useState(false)
  const [name, setName] = useState("")
  const node = graph[selected]
  useEffect(() => {
    if (startAdding) void open()
  }, [])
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
      if (!list.includes(type)) throw Error(tr("请从已加载的节点类型中选择"))
      const def: Definition = online ? await loadDefinition(type) : { input: {} }
      const id = indexInputs(graph).allocate()
      const inputs = !online
        ? structuredClone(basics[type])
        : Object.fromEntries(Object.entries(def.input.required || {}).map(([k, v]) => [k, initial(v)]))
      add(false)
      setName("")
      change({ ...graph, [id]: { class_type: type, inputs } }, id)
    } catch (e) {
      report(errorText(e))
    }
  }
  function remove() {
    const next = withoutNode(graph, selected)
    change(next, Object.keys(next)[0])
  }
  function link(field: string) {
    edit(editing === field ? "" : field)
  }
  return (
    <div className="inspector fields">
      <div className="row">
        <strong>{adding ? tr("节点库") : tr("节点参数")}</strong>
        <div className="spacer" />
        <button className="icon" aria-label={tr("关闭参数")} onClick={dismiss}>
          <X />
        </button>
      </div>
      <button className="secondary" onClick={() => (adding ? add(false) : open())}>
        <Plus size={15} />
        {adding ? tr("收起节点库") : tr("打开节点库")}
      </button>
      {adding && (
        <div className="fields">
          <input
            placeholder={tr("输入节点名称")}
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
            {tr("插入节点")}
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
              aria-label={tr("移除节点")}
              className="icon"
              disabled={Object.keys(graph).length <= 1}
              onClick={remove}
            >
              <Trash2 />
            </button>
          </div>
          {!!editableFields(node).length && (
            <button className="secondary" onClick={() => editNode(selected)}>
              {tr("交给 Agent 修改")}
            </button>
          )}
          {Object.entries(node.inputs).map(([name, value]) => {
            const update = (v: unknown) => {
              change(
                { ...graph, [selected]: { ...node, inputs: { ...node.inputs, [name]: v } } },
                selected,
              )
            }
            const spec = defs.get(node.class_type)?.input.required?.[name]
            const key = selected + "." + name
            const choicesForInput = name === "ckpt_name" ? models : choices(spec)
            return (
              <div className="port" key={key}>
                <button title={tr("编辑输入连接")} onClick={() => link(key)}>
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
                      aria-label={tr("来源节点")}
                      name="source"
                      required
                      defaultValue={isLink(value) ? value[0] : ""}
                    >
                      <option value="">{tr("选择来源节点")}</option>
                      {Object.entries(graph)
                        .filter(([id]) => id !== selected)
                        .map(([id, n]) => (
                          <option value={id} key={id}>
                            #{id} · {n.class_type} {defs.get(n.class_type)?.output?.join(" / ")}
                          </option>
                        ))}
                    </select>
                    <label>
                      {tr("输出序号（从 0 开始）")}
                      <input
                        type="number"
                        min={0}
                        name="port"
                        defaultValue={isLink(value) ? value[1] : 0}
                        required
                      />
                    </label>
                    <button className="secondary">{tr("连接")}</button>
                    {isLink(value) && (
                      <button
                        type="button"
                        onClick={() => {
                          update(spec ? initial(spec) : null)
                          edit("")
                        }}
                      >
                        {tr("断开连接")}
                      </button>
                    )}
                  </form>
                ) : isLink(value) ? (
                  <button onClick={() => link(key)}>
                    {tr("来自 #")}
                    {value[0]} {tr("· 输出")} {value[1]}
                  </button>
                ) : value === null ? (
                  <button className="accent" onClick={() => link(key)}>
                    {tr("请选择来源节点")}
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
                  <small>
                    {JSON.stringify(value)} {tr("· 请使用 JSON 编辑")}
                  </small>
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
