import { tr } from "./i18n.ts"
import { Check, CircleAlert, Cpu, LoaderCircle, RefreshCw } from "lucide-react"
import { engineLabels, type Status } from "../../shared/types"

export function engineLabel(status?: Status) {
  if (!status) return tr("正在启动")
  return tr(engineLabels[status.phase])
}

export function engineBusy(status?: Status) {
  return !!status && ["source", "dependencies", "starting"].includes(status.phase)
}

export function Engine({
  status,
  refresh,
  retry,
}: {
  status?: Status
  refresh: () => void
  retry: () => void
}) {
  const phase = status?.phase
  const failed = phase === "failed"
  const stages = ["source", "dependencies", "starting", "ready"]
  const current = stages.indexOf(phase ?? "")
  return (
    <section className="runtime" aria-live="polite">
      <div className="row">
        {failed ? <CircleAlert size={17} /> : <Cpu size={17} />}
        <strong>{engineLabel(status)}</strong>
        {status?.version && <small>ComfyUI v{status.version}</small>}
        <div className="spacer" />
        <button className="secondary" onClick={failed ? retry : refresh}>
          <RefreshCw size={14} />
          {failed ? tr("重试") : tr("刷新")}
        </button>
      </div>
      {engineBusy(status) && (
        <ol>
          {[tr("准备引擎"), tr("安装依赖"), tr("启动引擎")].map((label, index) => (
            <li key={label} className={current >= index ? "active" : ""}>
              {current > index ? (
                <Check size={13} />
              ) : current === index ? (
                <LoaderCircle size={13} className="spin" />
              ) : (
                index + 1
              )}
              {label}
            </li>
          ))}
        </ol>
      )}
      <p>{engineHint(status)}</p>
    </section>
  )
}

function engineHint(status?: Status) {
  if (!status) return tr("正在准备工作台")
  if (status.online) return tr("Agent 和画布共用工作台内置引擎。")
  switch (status.phase) {
    case "failed":
      return tr(
        "请检查网络、磁盘空间和 Python 环境。安装需要 uv 或 Python 3.11。排除问题后可重试，现有工作流会保留。",
      )
    case "starting":
      return tr("正在加载节点和原生画布，工作流可以继续编辑。")
    default:
      return tr("首次启动会自动安装原生画布和推理依赖，期间可以继续编辑工作流。")
  }
}
