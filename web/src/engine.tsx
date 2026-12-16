import { Check, CircleAlert, Cpu, LoaderCircle, RefreshCw } from "lucide-react"
import { engineLabels, type Status } from "../../shared/types"

export function engineLabel(status?: Status) {
  if (!status) return "检测引擎"
  if (status.phase === "external") return status.online ? "外部引擎已连接" : "外部引擎离线"
  return engineLabels[status.phase]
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
          {failed ? "重试" : "刷新"}
        </button>
      </div>
      {engineBusy(status) && (
        <ol>
          {["准备源码", "安装依赖", "启动引擎"].map((label, index) => (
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
  if (!status) return "正在检查工作台服务"
  if (status.online)
    return [status.phase === "external" ? status.comfy : "本机运行", status.device]
      .filter(Boolean)
      .join(" · ")
  switch (status.phase) {
    case "failed":
      return "请检查网络、磁盘空间和终端日志。安装需要 uv 或 Python 3.11。排除问题后可重试，现有工作流会保留。"
    case "editor":
      return "已启用仅编辑模式。移除 COMFY_MODE=editor 并重启工作台，即可使用本地引擎。"
    case "external":
      return "请检查外部服务地址 COMFY_URL。清空此项并重启即可切回本机运行。"
    case "starting":
      return "正在加载节点和原生画布，工作流可以继续编辑。"
    default:
      return "首次启动需联网下载源码和 Python 依赖，期间可以继续编辑工作流。"
  }
}
