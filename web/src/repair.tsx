import { useEffect, useState } from "react"
import { Cable, LocateFixed, ArrowRight, Check } from "lucide-react"
import { isLink, type Session, type RepairChoice, type RepairReport } from "../../shared/types"
import { outputId } from "../../shared/branches"
import { api, errorText } from "./api"
import { tr } from "./i18n"

const reasons = {
  missing: "输入未连接",
  dangling: "来源已移除",
  slot: "输出序号无效",
  type: "端口类型不匹配",
}

export function RepairReview({
  chat,
  blocked,
  readonly,
  locate,
  apply,
}: {
  chat: Session
  blocked: boolean
  readonly: boolean
  locate: (id: string) => void
  apply: (choices: RepairChoice[]) => Promise<void>
}) {
  const { id, revision, graph } = chat
  const [report, setReport] = useState<RepairReport>()
  const [selected, select] = useState<string[]>([])
  const [error, fail] = useState("")
  useEffect(() => {
    const controller = new AbortController()
    api<RepairReport>("/sessions/" + id + "/repairs", "POST", { revision }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return
        select(data.ports.map((p) => p.suggested?.toString() ?? ""))
        setReport(data)
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(errorText(e))
      })
    return () => controller.abort()
  }, [id, revision])
  if (!report) return <p role="status">{error || tr("正在校验工作流…")}</p>
  if (!report.ports.length) return <p role="status">{tr("没有发现可修复的断线。")}</p>
  const choices = report.ports.flatMap(({ node, field, sources }, i) => {
    const port = selected[i] !== "" && sources[Number(selected[i])]
    return port ? [{ node, field, source: port.source, slot: port.slot }] : []
  })
  return (
    <form
      className="repair-review"
      onSubmit={(e) => {
        e.preventDefault()
        if (blocked || readonly || !choices.length) return
        fail("")
        apply(choices).catch((e) => fail(errorText(e)))
      }}
    >
      <div className="branch-hint">
        <Cable size={18} />
        {tr("只保存选中的连线，不会运行工作流。")}
      </div>
      <div className="repair-list">
        {report.ports.map(({ node, field, reason, kind, sources, total, outputs }, i) => {
          const old = graph[node].inputs[field]
          const label = "#" + node + " " + graph[node].class_type + " · " + field
          return (
            <section key={node + "." + field}>
              <button
                type="button"
                disabled={blocked}
                onClick={() => locate(node)}
                title={tr("定位节点")}
              >
                <LocateFixed size={15} />
                {label}
              </button>
              <small>
                {tr(reasons[reason])}
                {isLink(old) && outputId.test(old[0]) ? " #" + old[0] + " [" + old[1] + "]" : ""}
              </small>
              <div className="repair-route">
                <select
                  aria-label={label}
                  disabled={!total || blocked || readonly}
                  value={selected[i]}
                  onChange={(e) => {
                    const value = e.currentTarget.value
                    fail("")
                    select((values) => values.map((v, j) => (i === j ? value : v)))
                  }}
                >
                  <option value="">
                    {tr(!total ? "无兼容来源" : selected[i] ? "跳过" : "选择来源节点")}
                  </option>
                  {sources.map(({ source, slot, previous }, index) => (
                    <option value={index} key={source + "." + slot}>
                      #{source} {graph[source].class_type} [{slot}]
                      {previous ? " · " + tr("上一版本") : ""}
                    </option>
                  ))}
                </select>
                <ArrowRight size={15} />
                <code>{kind}</code>
              </div>
              {total > sources.length && (
                <small>
                  {sources.length} / {total}
                </small>
              )}
              {!!outputs.length && (
                <small>
                  {tr("影响的输出")} {outputs.map((id) => "#" + id).join(", ")}
                </small>
              )}
            </section>
          )
        })}
      </div>
      {report.truncated && <small>{tr("本次显示前 50 个输入。")}</small>}
      {error && (
        <div className="bad" role="alert">
          {error}
        </div>
      )}
      <div className="row">
        <small>
          v{revision} · {choices.length} / {report.ports.length}
        </small>
        <div className="spacer" />
        {readonly ? (
          <small>{tr("请先退出只读诊断")}</small>
        ) : (
          <button className="primary" type="submit" disabled={blocked || !choices.length}>
            <Check size={16} />
            {tr("保存修复")}
          </button>
        )}
      </div>
    </form>
  )
}
