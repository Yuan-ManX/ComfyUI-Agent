import { tr } from "./i18n.ts"
import { useEffect, useRef, useState } from "react"
import { Columns2, ArrowUpRight, Download, LoaderCircle, Search, X } from "lucide-react"
import { activeJob, type Job } from "../../shared/types"
import { Empty } from "./ui"
import { Viewer, images, isImage, useAsset, type Output } from "./viewer"
import { instructionLabel } from "./workflow-tools"

const statuses = {
  success: "已完成",
  error: "失败",
  pending: "排队中",
  running: "运行中",
  cancelled: "已取消",
}

export function Media({ job, index, preview }: { job: Job; index: number; preview?: () => void }) {
  const { url, error } = useAsset({ job, index })
  const [expanded, show] = useState(false)
  const name = job.assets[index].filename
  if (error) return <p className="bad">{error}</p>
  if (!url) return <LoaderCircle className="spin" />
  return (
    <div className="media">
      {/\.(mp4|webm)$/i.test(name) ? (
        <video controls src={url} />
      ) : /\.(flac|wav|mp3|ogg)$/i.test(name) ? (
        <audio controls src={url} />
      ) : (
        <button
          className="view-output"
          aria-label={tr("预览作品 v") + job.revision + tr(" 图 ") + (index + 1)}
          onClick={(e) => {
            e.stopPropagation()
            if (preview) preview()
            else show(true)
          }}
        >
          <img src={url} alt={tr("图 ") + (index + 1)} />
        </button>
      )}
      <a href={url} download={name} title={tr("下载作品")} className="icon">
        <Download />
      </a>
      {expanded && <Viewer items={[{ job, index }]} start={0} close={() => show(false)} />}
    </div>
  )
}

type Preview = (job: Job, index: number, compare?: boolean) => void
type Props = {
  jobs: Job[]
  open?: (id: string) => void
  cancel: (j: Job) => void
  inspect?: (job: Job) => void
  feedRevision?: number
  art?: boolean
  session?: string
}

function Tile({
  job,
  index,
  preview,
  compact,
  inspect,
  open,
}: Output & Pick<Props, "inspect" | "open"> & { preview: Preview; compact?: boolean }) {
  const tile = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { rootMargin: "300px" },
    )
    observer.observe(tile.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <div className={compact ? "job-thumb" : "gallery-tile"} ref={tile}>
      <div>{visible && <Media job={job} index={index} preview={() => preview(job, index)} />}</div>
      {compact ? (
        <button
          title={tr("查看工作流版本")}
          aria-label={tr("查看 v") + job.revision}
          onClick={() => inspect?.(job)}
        >
          v{job.revision}
        </button>
      ) : (
        <div className="row">
          <button className="cut" title={tr("打开对话")} onClick={() => open?.(job.session)}>
            <span className="cut">{instructionLabel(job.title)}</span>
          </button>
          <button className="revision-link" onClick={() => inspect?.(job)}>
            {tr("查看 v")}
            {job.revision}
          </button>
        </div>
      )}
    </div>
  )
}
function Gallery({ jobs, session, inspect, open, preview }: Props & { preview: Preview }) {
  const [filter, search] = useState("")
  const [local, scope] = useState(false)
  const items = jobs
    .filter(
      (j) =>
        (!local || j.session === session) &&
        (instructionLabel(j.title) + " v" + j.revision)
          .toLowerCase()
          .includes(filter.trim().toLowerCase()),
    )
    .flatMap((job) => job.assets.map((_, index) => ({ job, index })))
  return (
    <section className="output-gallery">
      <div className="gallery-filter">
        <label>
          <Search size={16} />
          <input
            type="search"
            aria-label={tr("搜索作品")}
            placeholder={tr("搜索对话或版本")}
            value={filter}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        {session && (
          <button aria-pressed={local} onClick={() => scope(!local)}>
            {tr("当前对话")}
          </button>
        )}
        <small>
          {items.length} {tr("件")}
        </small>
      </div>
      {!items.length && (
        <Empty>
          {filter || local ? tr("没有匹配的作品") : tr("工作流运行完成后，生成的作品会显示在这里。")}
        </Empty>
      )}
      <div className="gallery-grid">
        {items.map(({ job, index }) => (
          <Tile
            key={job.id + ":" + index}
            job={job}
            index={index}
            preview={preview}
            inspect={inspect}
            open={open}
          />
        ))}
      </div>
    </section>
  )
}

export function JobList(props: Props) {
  const { jobs, open, cancel, inspect, art } = props
  const [viewer, show] = useState<{ items: Output[]; start: number; compare: boolean }>()
  function preview(job: Job, index: number, compare = false) {
    const siblings = jobs.filter((j) => j.session === job.session)
    // Feed runs oldest first. Compare a fresh render with its immediate predecessor.
    const items = images(props.feedRevision === undefined ? siblings : siblings.reverse())
    const start = items.findIndex((p) => p.job.id === job.id && p.index === index)
    if (start >= 0) show({ items, start, compare })
  }
  const photos = images(jobs)
  const completed =
    props.feedRevision === undefined
      ? []
      : jobs.filter(
          (j) => j.status === "success" && j.assets.length && j.assets.every((a) => isImage(a.filename)),
        )
  const latest = completed.findLast((j) => j.revision === props.feedRevision)
  const previous = new Set(completed.filter((j) => j !== latest))
  const sessions = new Map<string, number>()
  for (const { job } of photos) sessions.set(job.session, (sessions.get(job.session) ?? 0) + 1)
  return (
    <>
      {art ? (
        <Gallery {...props} preview={preview} />
      ) : (
        <div className="job-list">
          {!jobs.length && <Empty>{tr("暂时没有任务")}</Empty>}
          {previous.size > 0 && (
            <div className="job-strip" role="group" aria-label={tr("之前的作品")}>
              {photos
                .filter((p) => previous.has(p.job))
                .reverse()
                .map((p) => (
                  <Tile
                    key={p.job.id + ":" + p.index}
                    {...p}
                    compact
                    inspect={inspect}
                    preview={preview}
                  />
                ))}
            </div>
          )}
          {jobs
            .filter((job) => !previous.has(job))
            .map((job) => {
              const first = job.assets.findIndex((a) => isImage(a.filename))
              return (
                <div className="job" key={job.id} data-status={job.status}>
                  <div className="row">
                    {activeJob(job) && <LoaderCircle className="spin" size={16} />}
                    <span className={job.error ? "bad" : "accent"}>{tr(statuses[job.status])}</span>
                    {open && (
                      <button className="cut" onClick={() => open(job.session)}>
                        {instructionLabel(job.title)}
                        <ArrowUpRight size={14} />
                      </button>
                    )}
                    <small>
                      {inspect ? (
                        <button className="revision-link" onClick={() => inspect(job)}>
                          {tr("查看 v")}
                          {job.revision}
                        </button>
                      ) : (
                        "v" + job.revision
                      )}{" "}
                      · {new Date(job.created).toLocaleString(document.documentElement.lang)}
                    </small>
                    {activeJob(job) && (
                      <button title={tr("取消任务")} onClick={() => cancel(job)}>
                        <X size={15} />
                      </button>
                    )}
                  </div>
                  {job.targets && (
                    <div className="job-targets">
                      {tr("指定输出")} {job.targets.map((id) => "#" + id).join(" · ")}
                    </div>
                  )}
                  {job.error && <p className="bad">{tr(job.error)}</p>}
                  {first >= 0 && (sessions.get(job.session) ?? 0) > 1 && (
                    <button className="compare-toggle" onClick={() => preview(job, first, true)}>
                      <Columns2 size={15} />
                      {tr("滑动对比")}
                    </button>
                  )}
                  {job.assets.map((asset, index) => (
                    <div key={index}>
                      {job.assets.length > 1 && (
                        <small className="output-label">
                          {tr("图")} {index + 1}
                          {asset.nodeId && /^\d+(?::\d+)*$/.test(asset.nodeId)
                            ? " · #" + asset.nodeId
                            : ""}
                        </small>
                      )}
                      <Media job={job} index={index} preview={() => preview(job, index)} />
                    </div>
                  ))}
                </div>
              )
            })}
        </div>
      )}
      {viewer && <Viewer {...viewer} close={() => show(undefined)} inspect={inspect} />}
    </>
  )
}
