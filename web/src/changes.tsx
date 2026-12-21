import { tr } from "./i18n.ts"
import { useEffect, useMemo, useState } from "react"
import { ChevronDown, RotateCcw, GitBranch } from "lucide-react"
import { api } from "./api"
import type { Graph } from "../../shared/types"
import { outputBranches } from "../../shared/branches"
import { traceImpact } from "../../shared/impact"
import { changeSummary } from "./workflow-tools"

export function Changes({
  id,
  revision,
  graph,
  restore,
  locate,
  disabled,
  runChanged,
}: {
  id: string
  revision: number
  graph: Graph
  locate?: (id: string) => void
  restore?: (command: string) => void
  disabled?: boolean
  runChanged?: () => void
}) {
  const previous = usePreviousGraph(id, revision)
  const changes = useMemo(() => (previous ? changeSummary(previous, graph) : []), [previous, graph])
  const branches = useMemo(
    () => (previous && runChanged ? outputBranches(graph, previous) : []),
    [graph, previous, !!runChanged],
  )
  const affected = branches.filter((b) => b.changed.length)
  if (!changes.length) return null
  const { downstream } = traceImpact(
    graph,
    changes.map((c) => c.id),
  )
  return (
    <details className="change-summary" open={changes.length <= 3}>
      <summary>
        {tr("相较 v")}
        {revision - 1} {tr("的")} {changes.length} {tr("处改动")} <ChevronDown size={14} />
      </summary>
      {affected.length > 0 && branches.length > 1 && (
        <button className="affected-run" disabled={disabled} onClick={runChanged}>
          <GitBranch size={14} />
          {tr("只运行受影响的输出")}{" "}
          <b>
            {affected.length} / {branches.length}
          </b>
        </button>
      )}
      {downstream.length > 0 && (
        <small>
          {tr("当前连线还涉及")} {downstream.length} {tr("个下游节点")}
        </small>
      )}
      <div>
        {changes.map(({ id, label, detail, restore: command }, index) => (
          <div key={index}>
            {locate && Object.hasOwn(graph, id) ? (
              <button className="change-node" title={tr("在画布中定位")} onClick={() => locate(id)}>
                <span className="cut">
                  #{id}　{label}
                </span>
              </button>
            ) : (
              <span className="cut">
                #{id}　{label}
              </span>
            )}
            <b className="cut">{detail}</b>
            {restore && command && (
              <button
                className="restore-field"
                disabled={disabled}
                aria-label={tr("仅恢复 #") + id + tr(" 的") + label}
                title={tr("仅恢复该参数到 v") + (revision - 1) + tr(" 的值，保存为新版本")}
                onClick={() => restore(command)}
              >
                <RotateCcw size={13} />
              </button>
            )}
          </div>
        ))}
      </div>
    </details>
  )
}

export function usePreviousGraph(id: string, revision: number) {
  const key = id + ":" + revision
  const [baseline, set] = useState<{ key: string; graph: Graph | null }>()
  useEffect(() => {
    if (revision < 2) return
    const controller = new AbortController()
    api<Graph>("/sessions/" + id + "/versions/" + (revision - 1), "GET", undefined, controller.signal)
      .then((graph) => {
        if (!controller.signal.aborted) set({ key, graph })
      })
      .catch(() => {
        if (!controller.signal.aborted) set({ key, graph: null })
      })
    return () => controller.abort()
  }, [id, revision, key])
  return revision < 2 ? null : baseline?.key === key ? baseline.graph : undefined
}
