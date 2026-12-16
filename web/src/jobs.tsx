import { useEffect, useState } from "react"
import { ArrowUpRight, Download, LoaderCircle, X } from "lucide-react"
import { activeJob, type Job } from "../../shared/types"
import { request, errorText } from "./api"
import { Empty } from "./ui"
const statuses = {
  success: "已完成",
  error: "失败",
  pending: "排队中",
  running: "运行中",
  cancelled: "已取消",
}
export function Media({ job, index }: { job: Job; index: number }) {
  const [url, set] = useState("")
  const [error, fail] = useState("")
  const name = job.assets[index].filename
  useEffect(() => {
    let mounted = true,
      link = ""
    request("/jobs/" + job.id + "/files/" + index)
      .then((r) => r.blob())
      .then((b) => {
        if (mounted) set((link = URL.createObjectURL(b)))
      })
      .catch((e) => fail(errorText(e)))
    return () => {
      mounted = false
      URL.revokeObjectURL(link)
    }
  }, [job.id, index])
  if (error) return <p className="bad">{error}</p>
  if (!url) return <LoaderCircle className="spin" />
  return (
    <div className="media">
      {/\.(mp4|webm)$/i.test(name) ? (
        <video controls src={url} />
      ) : /\.(flac|wav|mp3|ogg)$/i.test(name) ? (
        <audio controls src={url} />
      ) : (
        <a href={url} target="_blank" rel="noreferrer">
          <img src={url} alt={name} />
        </a>
      )}
      <a href={url} download={name} title="下载作品" className="icon">
        <Download />
      </a>
    </div>
  )
}
export function JobList({
  jobs,
  open,
  cancel,
  inspect,
  art = false,
}: {
  jobs: Job[]
  open?: (id: string) => void
  cancel: (j: Job) => void
  inspect?: (job: Job) => void
  art?: boolean
}) {
  const list = art ? jobs.filter((j) => j.assets.length) : jobs
  return (
    <div className="job-list">
      {!list.length && (
        <Empty>{art ? "工作流运行完成后，生成的作品会显示在这里。" : "暂时没有任务"}</Empty>
      )}
      {list.map((job) => (
        <div className="job" key={job.id}>
          <div className="row">
            {activeJob(job) && <LoaderCircle className="spin" size={16} />}
            <span className={job.error ? "bad" : "accent"}>{statuses[job.status]}</span>
            {open && (
              <button className="cut" onClick={() => open(job.session)}>
                {job.title}
                <ArrowUpRight size={14} />
              </button>
            )}
            <small>
              {inspect ? (
                <button className="revision-link" onClick={() => inspect(job)}>
                  查看 v{job.revision}
                </button>
              ) : (
                "v" + job.revision
              )}{" "}
              · {new Date(job.created).toLocaleString()}
            </small>
            {activeJob(job) && (
              <button title="取消任务" onClick={() => cancel(job)}>
                <X size={15} />
              </button>
            )}
          </div>
          {job.error && <p className="bad">{job.error}</p>}
          {job.assets.map((a, i) => (
            <Media key={a.filename + i} job={job} index={i} />
          ))}
        </div>
      ))}
    </div>
  )
}
