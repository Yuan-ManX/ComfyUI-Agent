import { instructionLabel } from "./workflow-tools"
import { tr } from "./i18n.ts"
import { useEffect, useState } from "react"
import { History, RotateCcw } from "lucide-react"
import type { Graph, Job, Session, Version } from "../../shared/types"
import { api, errorText } from "./api"
import { Changes } from "./changes"
import { JobList } from "./jobs"

export function Revisions({
  id,
  revision,
  jobs,
  restore,
  cancel,
  notify,
}: {
  id: string
  revision: number
  jobs: Job[]
  restore: (session: Session, graph: Graph, revision: number) => Promise<void>
  cancel: (job: Job) => void
  notify: (s: string) => void
}) {
  const [session, setSession] = useState<Session>()
  const [versions, setVersions] = useState<Version[]>([])
  const [selected, select] = useState(revision)
  const [pending, setPending] = useState(false)
  const [snapshot, setSnapshot] = useState<{ revision: number; graph: Graph }>()
  const graph = snapshot?.revision === selected ? snapshot.graph : undefined
  const root = "/sessions/" + id
  useEffect(() => {
    Promise.all([api<Session>(root), api<Version[]>(root + "/versions")])
      .then(([s, v]) => {
        setSession(s)
        setVersions(v)
      })
      .catch((e) => notify(errorText(e)))
  }, [root])
  useEffect(() => {
    let active = true
    api<Graph>(root + "/versions/" + selected)
      .then((g) => {
        if (active) setSnapshot({ revision: selected, graph: g })
      })
      .catch((e) => notify(errorText(e)))
    return () => {
      active = false
    }
  }, [selected, root])
  const list = jobs.filter((j) => j.session === id && j.revision === selected)
  return (
    <>
      <strong>{session?.title}</strong>
      <div className="revision-list">
        {versions.map((v) => (
          <button
            key={v.revision}
            disabled={pending}
            aria-pressed={v.revision === selected}
            onClick={() => select(v.revision)}
          >
            <History size={14} />v{v.revision}
            <span className="cut">{tr(instructionLabel(v.label))}</span>
            <small>{new Date(v.created).toLocaleString(document.documentElement.lang)}</small>
          </button>
        ))}
      </div>
      {graph && session && (
        <>
          <div className="row">
            <strong>
              v{selected} · {Object.keys(graph).length} {tr("个节点")}
            </strong>
            <div className="spacer" />
            <button
              className="primary"
              disabled={pending}
              onClick={async () => {
                setPending(true)
                try {
                  await restore(session, graph, selected)
                } catch (e) {
                  notify(errorText(e))
                } finally {
                  setPending(false)
                }
              }}
            >
              <RotateCcw size={14} />
              {selected === session.revision ? tr("打开工作流") : tr("另存为新版本")}
            </button>
          </div>
          <Changes id={id} revision={selected} graph={graph} />
          <details>
            <summary>{tr("查看节点和参数")}</summary>
            <pre>{JSON.stringify(graph, null, 2)}</pre>
          </details>
          <JobList jobs={list} cancel={cancel} />
        </>
      )}
    </>
  )
}
