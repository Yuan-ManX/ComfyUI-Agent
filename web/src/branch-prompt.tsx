import { useMemo, useState } from "react"
import { GitFork, ArrowRight, RotateCcw, ShieldCheck } from "lucide-react"
import { isImageOutput } from "../../shared/branches"
import { branchCommand, planBranchPrompt, promptPath, type BranchEdit } from "../../shared/branch-prompt"
import type { Graph } from "../../shared/types"
import { tr } from "./i18n"

export function BranchPrompt({
  graph,
  edit,
  disabled,
  error,
  apply,
}: {
  graph: Graph
  edit: BranchEdit
  disabled: boolean
  error: string
  apply: (command: string) => void
}) {
  const [output, setOutput] = useState(edit.output)
  const [side, setSide] = useState(edit.side)
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    edit.text ? { [edit.output + edit.side]: edit.text } : {},
  )
  const source = promptPath(graph, output, side)
  const key = output + side
  const value = drafts[key] ?? source?.text ?? ""
  const change = (text: string) => setDrafts((d) => ({ ...d, [key]: text }))
  const command = branchCommand({ output, side, text: value })
  const plan = useMemo(
    () => planBranchPrompt(graph, { output, side, text: value }),
    [graph, output, side, value],
  )
  const path = plan.path ?? source?.path
  const valid = !!plan.graph && !disabled && command.length <= 12000
  const outputs = Object.keys(graph).filter((id) => isImageOutput(id, graph[id].class_type))
  return (
    <form
      className="branch-edit"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid) apply(command)
      }}
    >
      <label className="sampling-target">
        {tr("目标输出")}
        <select disabled={disabled} value={output} onChange={(e) => setOutput(e.target.value)}>
          {!outputs.includes(output) && (
            <option value={output} disabled>
              #{output}
            </option>
          )}
          {outputs.map((id) => (
            <option key={id} value={id}>
              #{id}　{graph[id].class_type}
            </option>
          ))}
        </select>
      </label>
      <div className="sampling-modes">
        {(["positive", "negative"] as const).map((s) => (
          <button
            key={s}
            disabled={disabled}
            type="button"
            aria-pressed={side === s}
            onClick={() => setSide(s)}
          >
            {tr(s === "positive" ? "正向提示词" : "负向提示词")}
          </button>
        ))}
      </div>
      {source && (
        <>
          <textarea
            disabled={disabled}
            autoFocus
            value={value}
            aria-label={tr("分支提示词")}
            rows={4}
            placeholder={tr("提示词")}
            onChange={(e) => change(e.target.value)}
          />
          <div className="branch-reset">
            <span>
              {tr("编码器")} #{source.path[3]}
            </span>
            <button
              type="button"
              disabled={disabled || source.text === value}
              onClick={() => change(source.text)}
            >
              <RotateCcw size={13} />
              {tr("恢复原值")}
            </button>
          </div>
        </>
      )}
      {path && (
        <ol className="branch-path">
          {path.toReversed().map((id, i) => {
            const copy = plan.copies?.find((c) => c.to === id)
            return (
              <li key={id} className={copy ? "forked" : ""}>
                {i > 0 && <ArrowRight className="branch-arrow" size={13} />}
                <small>{[tr("编码器"), tr("采样器"), "VAE", tr("输出")][i]}</small>
                <b>
                  {copy && <GitFork size={12} />}#{id}
                </b>
                {copy && (
                  <small>
                    #{copy.from} → #{id}
                  </small>
                )}
              </li>
            )
          })}
        </ol>
      )}
      <div className="branch-hint" role="status">
        {command.length > 12000 ? (
          tr("参数内容过长")
        ) : plan.error ? (
          tr(plan.error)
        ) : (
          <>
            <ShieldCheck size={17} />
            <span>
              {tr("仅更新 #")}
              {output} ·{" "}
              {plan.copies.length ? tr("拆分共享节点") + " × " + plan.copies.length : tr("沿用原节点")}
            </span>
          </>
        )}
      </div>
      {error && (
        <div role="alert" className="bad">
          {error}
        </div>
      )}
      <div className="row">
        <small>{tr("保存后需确认运行")}</small>
        <div className="spacer" />
        <button type="submit" className="primary" disabled={!valid}>
          {tr("保存修改")}
        </button>
      </div>
    </form>
  )
}
