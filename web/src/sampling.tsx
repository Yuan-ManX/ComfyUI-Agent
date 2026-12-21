import { tr } from "./i18n.ts"
import { useMemo, useState } from "react"
import { ArrowRight, GitFork, SlidersHorizontal, Layers3, RotateCcw } from "lucide-react"
import {
  numericId,
  planSampling,
  seriesPoints,
  type SamplingField,
  samplerIds,
  samplingCommand,
  samplingFields,
  type Sampling,
} from "../../shared/sampling"
import type { Graph } from "../../shared/types"
import { fieldLabel } from "./workflow-tools"

function suggested(field: SamplingField, current: unknown) {
  if (typeof current !== "number") return ""
  const delta = field === "steps" ? 10 : 1
  const min = field === "steps" ? 1 : 0
  const max = field === "steps" ? 150 : field === "cfg" ? 30 : Number.MAX_SAFE_INTEGER
  return [current - delta, current, current + delta]
    .filter((n) => n >= min && n <= max)
    .map((n) => (field === "cfg" && n !== current ? Number(n.toFixed(4)) : n))
    .join(", ")
}
const shortName = (field: SamplingField) =>
  field === "cfg" ? "CFG" : field === "steps" ? tr("步数") : tr("种子")

export function SamplingReview({
  graph,
  request,
  disabled,
  apply,
}: {
  graph: Graph
  request: Sampling
  disabled: boolean
  apply: (command: string) => void
}) {
  const [id, select] = useState(request.id)
  const [mode, setMode] = useState(request.series ? "series" : request.compare ? "compare" : "edit")
  const [field, setField] = useState<SamplingField>(request.series?.field ?? "steps")
  const [lists, setLists] = useState<Partial<Record<SamplingField, string>>>(() =>
    request.series ? { [request.series.field]: request.series.points.join(", ") } : {},
  )
  const compare = mode === "compare"
  const [entries, edit] = useState<Record<string, string>>({})
  const ids = samplerIds(graph).filter(numericId)
  const source = ids.includes(id) ? graph[id].inputs : undefined
  const list = lists[field] ?? suggested(field, source?.[field])
  const editPlan = useMemo<Sampling>(() => {
    if (mode === "series")
      return {
        id,
        compare: true,
        values: {},
        series: { field, points: seriesPoints(list) },
      }
    const values: Sampling["values"] = {}
    for (const field of samplingFields) {
      const v =
        entries[field] === undefined
          ? request.values[field]
          : entries[field] === ""
            ? undefined
            : Number(entries[field])
      if (v !== undefined && v !== source?.[field]) values[field] = v
    }
    return { id, compare, values }
  }, [mode, compare, id, source, entries, request, field, list])
  const { series } = editPlan
  const plan = useMemo(() => planSampling(graph, editPlan), [graph, editPlan])
  const valid = !!plan.graph
  return (
    <form
      className="sampling-review"
      onSubmit={(event) => {
        event.preventDefault()
        if (!disabled && valid) apply(samplingCommand(editPlan))
      }}
    >
      <div className="sampling-modes">
        <button
          type="button"
          aria-pressed={mode === "edit"}
          title={tr("修改原节点")}
          onClick={() => setMode("edit")}
        >
          <SlidersHorizontal size={15} />
          {tr("调整")}
        </button>
        <button
          type="button"
          aria-pressed={compare}
          title={tr("新增对照分支")}
          onClick={() => setMode("compare")}
        >
          <GitFork size={15} />
          {tr("单组")}
        </button>
        <button
          type="button"
          aria-pressed={mode === "series"}
          title={tr("多组对照")}
          onClick={() => setMode("series")}
        >
          <Layers3 size={15} />
          {tr("多组")}
        </button>
      </div>
      <label className="sampling-target">
        {tr("目标节点")}
        <select
          aria-label={tr("目标采样器")}
          value={source ? id : ""}
          onChange={(event) => select(event.target.value)}
        >
          <option value="" disabled>
            {tr("选择采样器")}
          </option>
          {ids.map((key) => (
            <option key={key} value={key}>
              #{key}　KSampler
            </option>
          ))}
        </select>
      </label>
      {series && (
        <section className="series-editor">
          <div role="group" aria-label={tr("对照参数")} className="series-fields">
            {samplingFields.map((key) => (
              <button
                type="button"
                key={key}
                onClick={() => setField(key)}
                aria-pressed={key === field}
                disabled={!!source && typeof source[key] !== "number"}
              >
                {shortName(key)}{" "}
                <b className="cut">{typeof source?.[key] === "number" ? String(source[key]) : "—"}</b>
              </button>
            ))}
          </div>
          <div className="series-input">
            <input
              maxLength={192}
              value={list}
              placeholder={field === "cfg" ? "5, 6, 7" : "20, 30, 40"}
              aria-label={tr("对照值")}
              aria-describedby="series-help"
              onChange={(e) => setLists({ ...lists, [field]: e.target.value })}
            />
            <button
              type="button"
              title={tr("以当前值为中心")}
              aria-label={tr("以当前值为中心")}
              onClick={() => setLists({ ...lists, [field]: undefined })}
            >
              <RotateCcw size={15} />
            </button>
          </div>
          <small id="series-help">{tr("用逗号分隔，其他参数固定")}</small>
          <div aria-live="polite">
            {plan.graph ? (
              <table>
                <thead>
                  <tr>
                    <th>{shortName(field)}</th>
                    <th>{tr("采样器")}</th>
                    <th>{tr("输出编号")}</th>
                    <th>{tr("分支")}</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.rows.map((row) => (
                    <tr key={row.value} className={row.reused ? "baseline" : ""}>
                      <td>{row.value}</td>
                      <td>#{row.sampler}</td>
                      <td>#{row.output}</td>
                      <td>{row.reused ? tr("原分支") : tr("新增分支")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="sampling-note">{tr(plan.error)}</div>
            )}
          </div>
        </section>
      )}
      {source && !series && (
        <div className="sampling-grid">
          <div>
            <span>{tr("参数")}</span>
            <span>{tr("当前")}</span>
            <span />
            <span>{compare ? tr("对照") : tr("修改后")}</span>
          </div>
          {samplingFields.map((field) => {
            const current = source[field]
            return (
              <label key={field} className={editPlan.values[field] === undefined ? "" : "changed"}>
                <span>{field === "cfg" ? "CFG" : fieldLabel(field)}</span>
                <span title={typeof current === "number" ? String(current) : undefined} className="cut">
                  {typeof current === "number" ? current : tr("不可改")}
                </span>
                <ArrowRight size={13} />
                <input
                  type="number"
                  aria-label={fieldLabel(field)}
                  min={field === "steps" ? 1 : 0}
                  max={field === "steps" ? 150 : field === "cfg" ? 30 : Number.MAX_SAFE_INTEGER}
                  step={field === "cfg" ? "any" : 1}
                  disabled={typeof current !== "number"}
                  placeholder={tr("保持不变")}
                  value={entries[field] ?? request.values[field] ?? ""}
                  onChange={(event) => edit({ ...entries, [field]: event.target.value })}
                />
              </label>
            )
          })}
        </div>
      )}
      {!series && (
        <div className="sampling-note" aria-live="polite">
          {!plan.graph ? (
            tr(plan.error)
          ) : compare ? (
            <>
              <strong>
                #{plan.added[0]} {tr("采样 → #")}
                {plan.added[1]} {tr("解码 → #")}
                {plan.added[2]} {tr("保存图像")}
              </strong>
              {tr("保留原分支，共用模型、提示词与潜空间输入。运行时会多采样一组图。")}
            </>
          ) : (
            <>
              <strong>
                {tr("仅更新 #")}
                {id}
                {tr("，保留现有连线")}
              </strong>
              {tr("可能影响")} {plan.impact.downstream.length} {tr("个下游节点")}
              {plan.impact.ends.length > 0 &&
                tr("，分支末端 ") +
                  plan.impact.ends
                    .slice(0, 4)
                    .map((key) => (numericId(key) ? "#" + key : tr("自定义节点")))
                    .join("、") +
                  (plan.impact.ends.length > 4 ? "…" : "")}
            </>
          )}
        </div>
      )}
      <div className="row">
        <small>{tr("保存后需确认运行")}</small>
        <div className="spacer" />
        <button type="submit" className="primary" disabled={!valid || disabled}>
          {series ? tr("保存对照") : compare ? tr("创建对照分支") : tr("保存修改")}
        </button>
      </div>
    </form>
  )
}
