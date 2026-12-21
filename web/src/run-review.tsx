import { tr, validationIssue } from "./i18n.ts"
import { useEffect, useMemo, useState } from "react"
import {
  AlertCircle,
  CheckCircle2,
  LoaderCircle,
  Play,
  GitBranch,
  Image,
  Eye,
  Check,
} from "lucide-react"
import { isLink, type Graph, type Session } from "../../shared/types"
import { api, errorText } from "./api"

import { outputBranches, selectOutputs, type RunScope } from "../../shared/branches"
import { usePreviousGraph } from "./changes"

type Report = { online: boolean; issues: string[]; brokenLinks?: boolean }

type Props = {
  chat: Session
  online: boolean
  busy: boolean
  scope: RunScope
  change: (scope: RunScope) => void
  save: (g: Graph, label: string) => Promise<void>
  run: (targets?: string[]) => void
  canvas: () => void
  repair: () => void
  choose: (prompt: string) => void
  library?: () => void
}

export function RunReview(props: Props) {
  const {
    chat: { id, graph, revision },
    busy,
    scope,
    change,
  } = props
  const previous = usePreviousGraph(id, revision)
  const branches = useMemo(() => outputBranches(graph, previous ?? undefined), [graph, previous])
  const affected = useMemo(() => branches.filter((b) => b.changed.length).map((b) => b.id), [branches])
  const targets = scope === "all" ? undefined : scope === "changed" ? affected : scope
  const selected = new Set(targets ?? branches.map((b) => b.id))
  const plan = useMemo(
    () =>
      targets
        ? selectOutputs(graph, targets, branches)
        : { graph, skipped: 0, shared: new Set<string>() },
    [graph, targets, branches],
  )
  const problem =
    scope === "changed" && previous === undefined
      ? tr("正在比较版本…")
      : scope === "changed" && !previous
        ? revision < 2
          ? tr("尚无上一版本可比较")
          : tr("未能读取上一版本")
        : !targets?.length
          ? scope === "changed"
            ? tr("与上一版本相比，没有图像分支发生改动")
            : tr("请至少选择一个输出")
          : tr("指定的输出不在当前工作流中，请重新选择")
  return (
    <>
      {(branches.length > 1 || scope !== "all") && (
        <section className="branch-picker" aria-label={tr("运行范围")}>
          <div className="branch-options">
            <strong>
              <GitBranch size={15} />
              {tr("运行范围")}
            </strong>
            <button disabled={busy} aria-pressed={scope === "all"} onClick={() => change("all")}>
              {tr("完整工作流")}
            </button>
            {revision > 1 && (
              <button
                disabled={busy || !previous}
                aria-pressed={scope === "changed"}
                onClick={() => change("changed")}
              >
                {tr("仅改动")} {previous ? affected.length : ""}
              </button>
            )}
          </div>
          <div className="branch-list">
            {branches.map((b) => {
              const Icon = b.kind === "SaveImage" ? Image : Eye
              const active = selected.has(b.id)
              const sampler = b.nodes.find((id) => graph[id].class_type === "KSampler")
              const params = sampler ? graph[sampler].inputs : undefined
              const steps = params?.steps
              return (
                <button
                  key={b.id}
                  disabled={busy}
                  aria-label={tr("输出 #") + b.id}
                  aria-pressed={active}
                  onClick={() =>
                    change(
                      branches
                        .filter((item) => (item.id === b.id ? !active : selected.has(item.id)))
                        .map((item) => item.id),
                    )
                  }
                >
                  <Icon size={17} />
                  <span className="branch-info">
                    <b className="cut">
                      #{b.id}　{b.kind === "SaveImage" ? tr("保存图像") : tr("预览图像")}
                    </b>
                    <small>
                      {b.nodes.length} {tr("个节点")}
                      {sampler ? tr(" · 采样 #") + sampler : ""}
                      {typeof steps === "number" ? " · " + steps + tr(" 步") : ""}
                    </small>
                    {params && (
                      <small>
                        {[
                          typeof params.cfg === "number" ? "CFG " + params.cfg : "",
                          typeof params.seed === "number" ? tr("种子") + " " + params.seed : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    )}
                  </span>
                  {b.changed.length > 0 && (
                    <em title={tr("改动节点 ") + b.changed.map((id) => "#" + id).join("、")}>
                      {tr("有改动")}
                    </em>
                  )}
                  <span className="branch-check">{active && <Check size={12} />}</span>
                </button>
              )
            })}
          </div>
          {plan && targets && (
            <details className="branch-scope">
              <summary>
                {scope === "changed" ? tr("对比 v") + (revision - 1) + " · " : ""}
                {tr("已选")} {targets.length} {tr("个图像输出 · 跳过")} {plan.skipped} {tr("个节点")}
                {plan.shared.size ? tr(" · 共用 ") + plan.shared.size + tr(" 个节点") : ""}
              </summary>
              <ul>
                {Object.entries(graph).map(([id, node]) => {
                  const included = Object.hasOwn(plan.graph, id)
                  return (
                    <li key={id} className={included ? "" : "skipped"}>
                      <span className="cut">
                        #{id}　{node.class_type}
                      </span>
                      <span>
                        {!included
                          ? tr("跳过")
                          : selected.has(id)
                            ? tr("目标输出")
                            : plan.shared.has(id)
                              ? tr("共用")
                              : tr("上游")}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </details>
          )}
        </section>
      )}
      {plan ? (
        <Preflight
          key={JSON.stringify(targets) ?? "all"}
          {...props}
          graph={plan.graph}
          targets={targets}
        />
      ) : (
        <p role="status">{problem}</p>
      )}
    </>
  )
}

function Preflight({
  chat,
  online,
  busy,
  save,
  run,
  canvas,
  repair,
  choose,
  library,
  graph,
  targets,
  change,
}: Props & { graph: Graph; targets?: string[] }) {
  const { revision } = chat
  const [report, setReport] = useState<Report>()
  const [models, setModels] = useState<string[]>()
  const [problem, fail] = useState("")
  const [refresh, retry] = useState(0)
  const loaders = Object.entries(graph).filter(
    ([, n]) => n.class_type === "CheckpointLoaderSimple" && !isLink(n.inputs.ckpt_name),
  )
  const missing = loaders.filter(
    ([, n]) => !n.inputs.ckpt_name || (models && !models.includes(String(n.inputs.ckpt_name))),
  )
  const nodes = Object.values(graph)
  const dimensions = nodes.find((n) =>
    ["EmptyImage", "EmptyLatentImage", "ImageScale"].includes(n.class_type),
  )?.inputs
  const samplers = Object.entries(graph).filter(([, n]) => n.class_type === "KSampler")
  useEffect(() => {
    const abort = new AbortController()
    fail("")
    setReport(undefined)
    if (!online) return
    Promise.all([
      api<Report>("/validate", "POST", graph, abort.signal),
      loaders.length ? api<string[]>("/models", "GET", undefined, abort.signal) : Promise.resolve([]),
    ])
      .then(([result, available]) => {
        if (!abort.signal.aborted) {
          setReport(result)
          setModels(available)
        }
      })
      .catch((e) => {
        if (!abort.signal.aborted) fail(errorText(e))
      })
    return () => abort.abort()
  }, [graph, online, refresh])
  const ready = report?.online && !report.issues.length && !missing.length && !problem
  return (
    <>
      <div className="run-summary">
        <b>v{revision}</b>
        <span>
          {nodes.length} {tr("个节点")}
        </span>
        {typeof dimensions?.width === "number" && typeof dimensions.height === "number" && (
          <span>
            {dimensions.width} × {dimensions.height}
          </span>
        )}
        {samplers.length === 1 && typeof samplers[0][1].inputs.steps === "number" && (
          <span>
            {samplers[0][1].inputs.steps} {tr("步")}
          </span>
        )}
        {samplers.length > 1 && (
          <span>
            {samplers.length} {tr("个采样器")}
          </span>
        )}
      </div>
      {samplers.length > 1 && (
        <div className="sampling-list">
          {samplers.map(([id, { inputs }]) => (
            <div key={id}>
              <b className="cut">#{id}</b>
              <span>
                {typeof inputs.steps === "number" ? inputs.steps + tr(" 步") : tr("步数由输入决定")}
              </span>
              <span>{typeof inputs.cfg === "number" ? "CFG " + inputs.cfg : tr("CFG 由输入决定")}</span>
            </div>
          ))}
        </div>
      )}
      {online && (
        <div
          className="review"
          role="status"
          data-state={ready ? "ready" : report || problem ? "issue" : "checking"}
        >
          <strong>
            {problem || (report && !ready) ? (
              <AlertCircle size={17} />
            ) : !report ? (
              <LoaderCircle size={16} className="spin" />
            ) : (
              <CheckCircle2 size={17} />
            )}
            {problem ||
              (!report
                ? tr("正在校验工作流…")
                : !report.online
                  ? tr("引擎暂不可用")
                  : ready
                    ? tr("工作流校验通过")
                    : missing.length
                      ? models?.length
                        ? tr("请选择可用的模型")
                        : tr("未安装 Checkpoint 模型")
                      : tr("请先修复工作流"))}
          </strong>
          {report &&
            !missing.length &&
            report.issues.slice(0, 6).map((issue) => <p key={issue}>{validationIssue(issue)}</p>)}
          {report?.brokenLinks && (
            <button type="button" className="secondary" disabled={busy} onClick={repair}>
              {tr("修复连线")}
            </button>
          )}
          {report &&
            !!missing.length &&
            (models?.length ? (
              <form
                className="fields"
                onSubmit={(e) => {
                  e.preventDefault()
                  const values = new FormData(e.currentTarget)
                  const next = structuredClone(chat.graph)
                  for (const [id] of missing) next[id].inputs.ckpt_name = String(values.get(id))
                  if (targets) change(targets)
                  save(next, tr("选择模型")).catch((e) => fail(errorText(e)))
                }}
              >
                {missing.map(([id]) => (
                  <label key={id}>
                    #{id} Checkpoint
                    <select required name={id} defaultValue="">
                      <option value="" disabled>
                        {tr("选择已安装模型")}
                      </option>
                      {models.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <button disabled={busy} className="secondary">
                  {tr("保存并重新校验")}
                </button>
              </form>
            ) : (
              <>
                <p>{tr("未找到兼容的 Checkpoint。可以先用纯色测试图检查出图流程。")}</p>
                <div className="row">
                  {library && (
                    <button className="secondary" onClick={library}>
                      {tr("模型与节点")}
                    </button>
                  )}
                  <button className="secondary" onClick={() => choose("/demo")}>
                    {tr("试用无模型工作流")}
                  </button>
                </div>
              </>
            ))}
          {(problem || (report && !report.online)) && (
            <button className="secondary" onClick={() => retry(refresh + 1)}>
              {tr("重新检查")}
            </button>
          )}
        </div>
      )}
      <p>{tr("请确认节点来源和参数可信。提交后将使用本机计算资源。")}</p>
      <div className="row">
        <button className="secondary" onClick={canvas}>
          {tr("检查画布")}
        </button>
        <button className="primary" disabled={busy || !online || !ready} onClick={() => run(targets)}>
          <Play size={15} />
          {tr("确认提交")}
        </button>
      </div>
    </>
  )
}
