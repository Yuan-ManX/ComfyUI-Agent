import { tr } from "./i18n.ts"
import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowRight,
  ArrowLeftRight,
  Check,
  ChevronDown,
  Crosshair,
  Dices,
  LoaderCircle,
  Redo2,
  RotateCcw,
  Search,
  Undo2,
  X,
} from "lucide-react"
import type { Graph } from "../../shared/types"
import { describeNode } from "./node-list"
import { fieldLabel, tunableInputs, tuningPlan, type Edits } from "./workflow-tools"
import "./tuning.css"

type Props = {
  graph: Graph
  selected: string
  busy: boolean
  blocked: boolean
  pending: (changed: boolean) => void
  focus: (id: string) => void
  apply: (command: string) => void
  close: () => void
}
const ranges: Record<string, [number, number, number]> = {
  steps: [1, 150, 1],
  cfg: [0, 30, 0.1],
  denoise: [0, 1, 0.01],
  strength: [0, 1, 0.01],
}
export function Tuning({ graph, selected, busy, blocked, pending, focus, apply, close }: Props) {
  const [query, search] = useState("")
  const [review, reviewing] = useState(false)
  const [edits, set] = useState<Edits>({})
  const [undo, remember] = useState<Edits[]>([])
  const [redo, forward] = useState<Edits[]>([])
  const grouping = useRef("")
  const panel = useRef<HTMLDivElement>(null)
  const nodes = useMemo(() => tunableInputs(graph), [graph])
  const { changes, command, problem, affected } = useMemo(() => tuningPlan(graph, edits), [graph, edits])
  const count = changes.length
  useEffect(() => {
    if (!count) reviewing(false)
  }, [count])
  const changedKeys = new Set(changes.map((c) => c.id + "." + c.field))
  const filter = query.trim().toLowerCase()
  const shown = nodes.filter(({ id, fields }) => {
    const node = graph[id]
    return (
      "#" +
      id +
      " " +
      node.class_type +
      " " +
      describeNode(node).name +
      " " +
      fields.map((f) => fieldLabel(f) + " " + f).join(" ")
    )
      .toLowerCase()
      .includes(filter)
  })
  useEffect(() => pending(count > 0), [count, pending])
  useEffect(() => {
    if (!selected || review) return
    const card = panel.current?.querySelector<HTMLDetailsElement>('[data-selected="true"]')
    if (!card) return
    card.open = true
    card.scrollIntoView({ block: "nearest" })
  }, [selected, review])
  function update(next: Edits, group = "") {
    if (!group || grouping.current !== group) remember([...undo.slice(-39), edits])
    grouping.current = group
    forward([])
    set(next)
  }
  function modify(id: string, values: Record<string, string>, group = "") {
    const next = { ...edits }
    for (const [field, value] of Object.entries(values)) {
      const key = id + "." + field
      const original = graph[id].inputs[field]
      if (value === String(original)) delete next[key]
      else next[key] = value
    }
    update(next, group)
  }
  function travel(back: boolean) {
    const source = back ? undo : redo
    if (!source.length) return
    grouping.current = ""
    remember(back ? undo.slice(0, -1) : [...undo, edits])
    forward(back ? [...redo, edits] : redo.slice(0, -1))
    reviewing(false)
    set(source[source.length - 1])
  }
  return (
    <div className="tuning">
      <div className="tuning-tools">
        {review ? (
          <strong>{tr("待应用的修改")}</strong>
        ) : (
          <label>
            <Search size={15} />
            <input
              type="search"
              aria-label={tr("筛选可调参数")}
              placeholder={tr("搜索节点或参数")}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        )}
        <button
          disabled={!undo.length || busy}
          title={tr("撤销调参")}
          aria-label={tr("撤销调参")}
          onClick={() => travel(true)}
        >
          <Undo2 />
        </button>
        <button
          disabled={!redo.length || busy}
          title={tr("重做调参")}
          aria-label={tr("重做调参")}
          onClick={() => travel(false)}
        >
          <Redo2 />
        </button>
        <button title={tr("关闭调参")} aria-label={tr("关闭调参")} disabled={busy} onClick={close}>
          <X />
        </button>
      </div>
      <div className="tuning-scroll" ref={panel} key={String(review)}>
        {review ? (
          <div className="tuning-review">
            {changes.map(({ id, field, original, value }) => (
              <div key={id + "." + field}>
                <span>
                  #{id}　{fieldLabel(field)}
                </span>
                <button
                  title={tr("撤回这项修改")}
                  aria-label={tr("撤回 #") + id + " " + field}
                  disabled={busy}
                  onClick={() => modify(id, { [field]: String(original) })}
                >
                  <RotateCcw />
                </button>
                <div className={field === "text" ? "long-change" : ""}>
                  <del>{String(original) || tr("空")}</del>
                  <ArrowRight size={14} />
                  <b>{String(value) || tr("空")}</b>
                </div>
              </div>
            ))}
            {affected.length > 0 && (
              <small>
                {tr("涉及的下游节点")}
                {affected.map((id) => (
                  <button
                    key={id}
                    type="button"
                    title={tr("在画布定位")}
                    aria-label={tr("定位下游节点 #") + id}
                    onClick={() => focus(id)}
                    disabled={busy}
                  >
                    #{id}
                  </button>
                ))}
              </small>
            )}
          </div>
        ) : (
          <>
            {!shown.length && (
              <p className="empty">
                {filter ? tr("没有匹配的参数") : tr("当前工作流没有可直接调整的参数")}
              </p>
            )}
            {shown.map(({ id, fields }) => {
              const node = graph[id]
              const { Icon, color, name } = describeNode(node)
              const value = (field: string) => edits[id + "." + field] ?? String(node.inputs[field])
              const edited = fields.filter((f) => changedKeys.has(id + "." + f)).length
              return (
                <details key={id} open data-selected={id === selected}>
                  <summary>
                    <Icon size={16} color={color} />
                    <span className="cut">{name}</span>
                    <small>#{id}</small>
                    {edited > 0 && <b>{edited}</b>}
                    <button
                      aria-label={tr("在画布定位 #") + id}
                      title={tr("在画布定位")}
                      disabled={busy}
                      onClick={(e) => {
                        e.preventDefault()
                        focus(id)
                      }}
                    >
                      <Crosshair />
                    </button>
                    <ChevronDown size={15} />
                  </summary>
                  <div className="tuning-fields">
                    {fields.map((field) => {
                      const key = id + "." + field
                      const text = field === "text"
                      const range = Object.hasOwn(ranges, field) ? ranges[field] : undefined
                      const changed = changedKeys.has(key)
                      const label = "#" + id + " " + fieldLabel(field)
                      const initial = String(node.inputs[field])
                      const current = value(field)
                      const onChange = (raw: string) => modify(id, { [field]: raw }, key)
                      const end = () => {
                        grouping.current = ""
                      }
                      const random = field === "seed" || field === "noise_seed"
                      const color = field === "color" && node.class_type === "EmptyImage"
                      return (
                        <div
                          className={
                            "tuning-field" +
                            (text || (random && current.length > 13) ? " wide-field" : "")
                          }
                          key={field}
                          data-changed={changed}
                        >
                          <div>
                            <label htmlFor={"tune-" + key}>{fieldLabel(field)}</label>
                            {field === "width" && fields.includes("height") && (
                              <button
                                title={tr("交换宽高")}
                                aria-label={tr("交换 #") + id + tr(" 宽高")}
                                disabled={busy}
                                onClick={() => modify(id, { width: value("height"), height: current })}
                              >
                                <ArrowLeftRight />
                              </button>
                            )}
                            {random && (
                              <button
                                title={tr("随机生成种子")}
                                aria-label={tr("随机生成 #") + id + tr(" 种子")}
                                disabled={busy}
                                onClick={() =>
                                  modify(id, {
                                    [field]: String(crypto.getRandomValues(new Uint32Array(1))[0]),
                                  })
                                }
                              >
                                <Dices />
                              </button>
                            )}
                            {changed && (
                              <button
                                title={tr("恢复原值")}
                                aria-label={tr("恢复 ") + label}
                                disabled={busy}
                                onClick={() => modify(id, { [field]: initial })}
                              >
                                <RotateCcw />
                              </button>
                            )}
                          </div>
                          {text ? (
                            <textarea
                              id={"tune-" + key}
                              aria-label={label}
                              disabled={busy}
                              rows={3}
                              value={current}
                              onChange={(e) => onChange(e.target.value)}
                              onBlur={end}
                            />
                          ) : (
                            <div className="tuning-value">
                              {color && (
                                <input
                                  aria-label={"#" + id + tr(" 拾色器")}
                                  type="color"
                                  disabled={busy}
                                  value={
                                    "#" +
                                    Math.max(0, Math.min(0xffffff, Math.round(+current)))
                                      .toString(16)
                                      .padStart(6, "0")
                                  }
                                  onChange={(e) =>
                                    onChange(String(parseInt(e.target.value.slice(1), 16)))
                                  }
                                  onBlur={end}
                                />
                              )}
                              <input
                                id={"tune-" + key}
                                aria-label={label}
                                type="number"
                                step={range?.[2] ?? "any"}
                                disabled={busy}
                                value={current}
                                onChange={(e) => onChange(e.target.value)}
                                onBlur={end}
                              />
                            </div>
                          )}
                          {range && (
                            <input
                              type="range"
                              min={range[0]}
                              max={range[1]}
                              step={range[2]}
                              aria-label={label + tr("滑块")}
                              disabled={busy}
                              value={current || 0}
                              onChange={(e) => onChange(e.target.value)}
                              onPointerUp={end}
                              onBlur={end}
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </details>
              )
            })}
          </>
        )}
      </div>
      <div className="tuning-bottom">
        {blocked || problem ? (
          <small role="alert">{blocked ? tr("请先保存或放弃画布修改") : problem}</small>
        ) : (
          count > 0 && (
            <small role="status">
              {count} {tr("项修改　·")} {affected.length} {tr("个下游节点")}
            </small>
          )
        )}
        <div>
          {review ? (
            <button disabled={busy} onClick={() => reviewing(false)}>
              {tr("继续调整")}
            </button>
          ) : (
            <button disabled={!count || busy} onClick={() => update({})}>
              <RotateCcw />
              {tr("重置")}
            </button>
          )}
          <button
            className="primary"
            disabled={busy || blocked || !command}
            onClick={() => (review ? apply(command) : reviewing(true))}
          >
            {busy ? <LoaderCircle className="spin" /> : review ? <Check /> : <ArrowRight />}
            {review ? tr("校验并保存") : tr("检查修改")}
          </button>
        </div>
      </div>
    </div>
  )
}
