import { useEffect, useState } from "react"
import { History, RotateCcw } from "lucide-react"
import type { Graph, Job, Session, Version } from "../../shared/types"
import { api, errorText } from "./api"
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
  const [graph, setGraph] = useState<Graph>()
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
    setGraph(undefined)
    api<Graph>(root + "/versions/" + selected)
      .then((g) => {
        if (active) setGraph(g)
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
            aria-pressed={v.revision === selected}
            onClick={() => select(v.revision)}
          >
            <History size={14} />v{v.revision}
            <span className="cut">{v.label}</span>
            <small>{new Date(v.created).toLocaleString()}</small>
          </button>
        ))}
      </div>
      {graph && session && (
        <>
          <div className="row">
            <strong>
              v{selected} · {Object.keys(graph).length} 个节点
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
              {selected === session.revision ? "打开工作流" : "另存为新版本"}
            </button>
          </div>
          <details>
            <summary>查看节点和参数</summary>
            <pre>{JSON.stringify(graph, null, 2)}</pre>
          </details>
          <JobList jobs={list} cancel={cancel} />
        </>
      )}
    </>
  )
}
