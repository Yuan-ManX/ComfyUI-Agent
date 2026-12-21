import { tr } from "./i18n.ts"
import { useEffect, useRef, useState, type PointerEvent } from "react"
import { createPortal } from "react-dom"
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  History,
  LoaderCircle,
  Minus,
  Plus,
  Scan,
  Workflow,
  X,
} from "lucide-react"
import { changeSummary } from "./workflow-tools"
import { api, request, errorText } from "./api"
import type { Idea } from "./ideas"
import type { Graph, Job } from "../../shared/types"
import "./viewer.css"

// Gallery images are stored in two 2×2 sheets.
export function IdeaCover({ idea, fit = false }: { idea: Idea; fit?: boolean }) {
  const { id, focus, tile } = idea
  if (tile === undefined)
    return (
      <img className="idea-image" src={"/" + id + ".webp"} style={{ objectPosition: focus }} alt="" />
    )
  const x = (tile % 2) * 768 + 4,
    y = Math.floor((tile % 4) / 2) * 512 + 4
  return (
    <svg
      aria-hidden
      className="idea-image"
      viewBox={[x, y, 760, 504].join(" ")}
      preserveAspectRatio={fit ? "xMidYMid meet" : "xMidYMid slice"}
    >
      <svg x={x} y={y} width="760" height="504" overflow="hidden">
        <image
          x={-x}
          y={-y}
          href={tile < 4 ? "/gallery.webp" : "/gallery2.webp"}
          width="1536"
          height="1024"
        />
      </svg>
    </svg>
  )
}
export type Output = { job: Job; index: number }
type Photo = Output | { idea: Idea }
export const isImage = (name: string) => /\.(png|webp|jpe?g|avif|gif)$/i.test(name)
export function images(jobs: Job[]) {
  return jobs.flatMap((job) =>
    job.assets.flatMap((asset, index) => (isImage(asset.filename) ? [{ job, index }] : [])),
  )
}
function label(photo: Photo) {
  if ("idea" in photo) return tr(photo.idea.name)
  const { job, index } = photo
  const node = job.assets[index].nodeId
  return (
    "v" +
    job.revision +
    (node && /^\d+(?::\d+)*$/.test(node) ? " · #" + node : "") +
    tr(" · 图 ") +
    (index + 1)
  )
}

// Share authenticated responses only while a thumbnail or a viewer is using them.
const resources = new Map<string, { refs: number; controller: AbortController; url: Promise<string> }>()
export function useAsset(photo?: Photo): { url?: string; error?: string } {
  const path = photo && "job" in photo ? "/jobs/" + photo.job.id + "/files/" + photo.index : ""
  const [state, set] = useState<{ path: string; url?: string; error?: string }>()
  useEffect(() => {
    if (!path) return
    let active = true
    let resource = resources.get(path)
    if (!resource) {
      const controller = new AbortController()
      const url = request(path, "GET", undefined, controller.signal)
        .then((r) => r.blob())
        .then((blob) => URL.createObjectURL(blob))
      resource = { refs: 0, controller, url }
      resources.set(path, resource)
    }
    resource.refs++
    resource.url.then(
      (url) => {
        if (active) set({ path, url })
      },
      (e) => {
        if (active) set({ path, error: errorText(e) })
      },
    )
    return () => {
      active = false
      if (--resource.refs === 0) {
        resources.delete(path)
        resource.controller.abort()
        void resource.url.then(
          (url) => URL.revokeObjectURL(url),
          () => {},
        )
      }
    }
  }, [path])
  return state?.path === path ? state : {}
}

function Picture({ photo, thumb = false }: { photo: Photo; thumb?: boolean }) {
  const { url, error } = useAsset(photo)
  if ("idea" in photo) return <IdeaCover idea={photo.idea} fit={!thumb} />
  if (error) return <small role="alert">{tr("作品加载失败")}</small>
  return url ? (
    <img src={url} draggable={false} alt={thumb ? "" : label(photo)} />
  ) : (
    <LoaderCircle className="spin" size={18} />
  )
}
type Props = {
  items: Photo[]
  start: number
  compare?: boolean
  close: () => void
  inspect?: (job: Job) => void
  useIdea?: (idea: Idea) => void
}
const fit = { scale: 1, x: 0, y: 0 }
type Point = { x: number; y: number }
const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
function clamp(v: number, max: number) {
  return Math.max(-max, Math.min(v, max))
}
export function Viewer({ items, start, compare, close, inspect, useIdea }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [current, show] = useState(compare && items.length > 1 ? (start + 1) % items.length : start)
  const [left, pin] = useState<number | null>(compare && items.length > 1 ? start : null)
  const [position, move] = useState(50)
  const [view, transform] = useState(fit)
  const pointers = useRef(new Map<number, Point>())
  const swipe = useRef<Point | null>(null)
  const photo = items[current]
  const { url } = useAsset(photo)
  const comparing = left !== null
  const reference = comparing ? items[left] : undefined
  function select(next: number) {
    if (next === left) pin(current)
    show(next)
    if (!comparing) transform(fit)
  }
  function next(delta: number) {
    let next = (current + delta + items.length) % items.length
    if (next === left && items.length > 2) next = (next + delta + items.length) % items.length
    select(next)
  }
  function toggleCompare() {
    if (comparing) pin(null)
    else {
      pin(current)
      next(1)
      move(50)
    }
  }
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    const observer = new ResizeObserver(() => transform(fit))
    observer.observe(stage.current!)
    return () => {
      observer.disconnect()
      el.close()
    }
  }, [])
  useEffect(() => {
    dialog.current
      ?.querySelector('.viewer-film [aria-pressed="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [current])

  // Keep the point under the cursor or between the fingers fixed while zooming.
  function zoom(factor: number, anchor?: Point, to = anchor) {
    const box = stage.current!.getBoundingClientRect()
    const image = stage.current!.querySelector<HTMLImageElement | SVGSVGElement>(
      ".viewer-image :is(img,svg.idea-image)",
    )
    const aspect =
      image instanceof HTMLImageElement
        ? image.naturalWidth / image.naturalHeight
        : image
          ? image.viewBox.baseVal.width / image.viewBox.baseVal.height
          : 0
    const width = aspect ? Math.min(box.width, box.height * aspect) : box.width
    const height = aspect ? Math.min(box.height, box.width / aspect) : box.height
    transform((prev) => {
      const scale = Math.min(8, Math.max(1, prev.scale * factor))
      const ratio = scale / prev.scale
      const x = anchor ? anchor.x - box.left - box.width / 2 : 0
      const y = anchor ? anchor.y - box.top - box.height / 2 : 0
      return {
        scale,
        x: clamp(
          x + (prev.x - x) * ratio + (anchor && to ? to.x - anchor.x : 0),
          Math.max(0, width * scale - box.width) / 2,
        ),
        y: clamp(
          y + (prev.y - y) * ratio + (anchor && to ? to.y - anchor.y : 0),
          Math.max(0, height * scale - box.height) / 2,
        ),
      }
    })
  }
  useEffect(() => {
    const el = stage.current!
    function wheel(e: WheelEvent) {
      e.preventDefault()
      zoom(Math.exp(-clamp(e.deltaY, 100) * 0.003), { x: e.clientX, y: e.clientY })
    }
    el.addEventListener("wheel", wheel, { passive: false })
    return () => el.removeEventListener("wheel", wheel)
  }, [])
  function drag(event: PointerEvent) {
    const points = pointers.current
    const from = points.get(event.pointerId)
    if (!from) return
    const to = { x: event.clientX, y: event.clientY }
    points.set(event.pointerId, to)
    const second = [...points.values()].find((p) => p !== to)
    if (second)
      zoom(
        distance(second, to) / Math.max(1, distance(second, from)),
        mid(from, second),
        mid(to, second),
      )
    else if (view.scale > 1) zoom(1, from, to)
  }
  function layer(item: Photo) {
    return (
      <div
        className="viewer-image"
        style={{ transform: "translate(" + view.x + "px," + view.y + "px) scale(" + view.scale + ")" }}
      >
        <Picture photo={item} />
      </div>
    )
  }
  const first = Math.max(0, Math.min(current - 5, items.length - 11))
  return createPortal(
    <dialog
      ref={dialog}
      className="viewer"
      aria-label={tr("图像查看器")}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onMouseDown={(e) => {
        if (e.target === dialog.current) close()
      }}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return
        if (e.key === "ArrowRight") next(1)
        else if (e.key === "ArrowLeft") next(-1)
        else if (e.key === "+" || e.key === "=") zoom(1.25)
        else if (e.key === "-") zoom(0.8)
        else if (e.key === "0") transform(fit)
        else return
        e.preventDefault()
      }}
    >
      <div className="viewer-inner">
        <header>
          <strong className="cut" aria-live="polite">
            {label(photo)}
          </strong>
          <small>
            {current + 1} / {items.length}
          </small>
          <div className="spacer" />
          {items.length > 1 && (
            <button className="viewer-compare" aria-pressed={comparing} onClick={toggleCompare}>
              <Columns2 size={16} />
              {tr("对比")}
            </button>
          )}
          {"job" in photo && inspect && (
            <button
              title={tr("查看工作流版本")}
              aria-label={tr("查看工作流版本")}
              onClick={() => {
                close()
                inspect(photo.job)
              }}
            >
              <History size={17} />
              <span>{tr("版本")}</span>
            </button>
          )}
          {"job" in photo && url && (
            <a
              title={tr("下载作品")}
              aria-label={tr("下载作品")}
              href={url}
              download={photo.job.assets[photo.index].filename}
            >
              <Download size={17} />
            </a>
          )}
          <button aria-label={tr("关闭查看器")} title={tr("关闭")} onClick={close}>
            <X size={20} />
          </button>
        </header>
        <div
          className="viewer-stage"
          ref={stage}
          data-zoomed={view.scale > 1}
          onDoubleClick={(e) =>
            view.scale > 1 ? transform(fit) : zoom(2, { x: e.clientX, y: e.clientY })
          }
          onPointerDown={(e) => {
            if (e.button !== 0 || pointers.current.size >= 2) return
            e.currentTarget.setPointerCapture(e.pointerId)
            const point = { x: e.clientX, y: e.clientY }
            pointers.current.set(e.pointerId, point)
            swipe.current = pointers.current.size === 1 && view.scale === 1 ? point : null
          }}
          onPointerMove={drag}
          onPointerUp={(e) => {
            const start = swipe.current
            swipe.current = null
            if (
              start &&
              Math.abs(e.clientX - start.x) > Math.max(50, Math.abs(e.clientY - start.y) * 1.5)
            )
              next(e.clientX > start.x ? -1 : 1)
          }}
          onLostPointerCapture={(e) => {
            pointers.current.delete(e.pointerId)
            swipe.current = null
          }}
        >
          {layer(photo)}
          {reference && (
            <>
              <div
                className="viewer-left"
                style={{ clipPath: "inset(0 " + (100 - position) + "% 0 0)" }}
              >
                {layer(reference)}
              </div>
              <span className="viewer-tag a">A　{label(reference)}</span>
              <span className="viewer-tag b">B　{label(photo)}</span>
              <div
                className="viewer-divider"
                style={{ left: position + "%" }}
                onDoubleClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onPointerMove={(e) => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                  const rect = stage.current!.getBoundingClientRect()
                  move(Math.max(0, Math.min(100, (100 * (e.clientX - rect.left)) / rect.width)))
                }}
              >
                <button
                  role="slider"
                  aria-label={tr("左右作品对比分界")}
                  aria-valuenow={Math.round(position)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === "ArrowLeft" || e.key === "ArrowRight")
                      move(Math.min(100, Math.max(0, position + (e.key === "ArrowLeft" ? -2 : 2))))
                    if (e.key === "Home") move(0)
                    if (e.key === "End") move(100)
                  }}
                >
                  <ArrowLeftRight size={16} />
                </button>
              </div>
            </>
          )}
        </div>
        {reference &&
          "job" in reference &&
          "job" in photo &&
          reference.job.revision !== photo.job.revision && (
            <Comparison
              key={reference.job.id + ":" + photo.job.id}
              before={reference.job}
              after={photo.job}
            />
          )}
        {"idea" in photo && !comparing && <p className="viewer-caption">{tr(photo.idea.prompt)}</p>}
        <div className="viewer-tools">
          <button aria-label={tr("缩小图片")} disabled={view.scale <= 1} onClick={() => zoom(0.8)}>
            <Minus size={16} />
          </button>
          <button className="viewer-scale" title={tr("重置缩放")} onClick={() => transform(fit)}>
            {Math.round(view.scale * 100)}%
          </button>
          <button aria-label={tr("放大图片")} disabled={view.scale >= 8} onClick={() => zoom(1.25)}>
            <Plus size={16} />
          </button>
          <button aria-label={tr("适应窗口")} onClick={() => transform(fit)}>
            <Scan size={16} />
          </button>
          {comparing && (
            <button
              aria-label={tr("交换左右图片")}
              title={tr("交换左右图片")}
              onClick={() => select(left)}
            >
              <ArrowLeftRight size={16} />
            </button>
          )}
          {"idea" in photo && useIdea && (
            <button
              className="primary"
              onClick={() => {
                close()
                useIdea(photo.idea)
              }}
            >
              <Workflow size={15} />
              {current === start ? tr("编辑提示词") : tr("使用示例")}
            </button>
          )}
        </div>
        {items.length > 1 && (
          <div className="viewer-strip">
            <button aria-label={tr("上一张图片")} onClick={() => next(-1)}>
              <ChevronLeft size={18} />
            </button>
            <div className="viewer-film">
              {items.slice(first, first + 11).map((item, i) => (
                <button
                  key={first + i}
                  title={label(item)}
                  aria-label={tr("预览 ") + label(item)}
                  aria-pressed={first + i === current}
                  onClick={() => select(first + i)}
                >
                  <Picture photo={item} thumb />
                  {comparing && (left === first + i || current === first + i) && (
                    <b>{left === first + i ? "A" : "B"}</b>
                  )}
                </button>
              ))}
            </div>
            <button aria-label={tr("下一张图片")} onClick={() => next(1)}>
              <ChevronRight size={18} />
            </button>
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  )
}

function Comparison({ before, after }: { before: Job; after: Job }) {
  const [changes, set] = useState<ReturnType<typeof changeSummary> | null>()
  useEffect(() => {
    const controller = new AbortController()
    Promise.all(
      [before, after].map((job) =>
        api<Graph>(
          "/sessions/" + job.session + "/versions/" + job.revision,
          "GET",
          undefined,
          controller.signal,
        ),
      ),
    )
      .then(([a, b]) => {
        if (!controller.signal.aborted) set(changeSummary(a, b))
      })
      .catch(() => {
        if (!controller.signal.aborted) set(null)
      })
    return () => controller.abort()
  }, [before, after])
  function value(label: string, detail: string) {
    if (label !== tr("颜色") || !/^\d+ → \d+$/.test(detail)) return detail
    const colors = detail.split(" → ").map(Number)
    if (colors.some((v) => v > 0xffffff)) return detail
    return colors.map((color, i) => {
      const hex = "#" + color.toString(16).padStart(6, "0").toUpperCase()
      return (
        <span key={i}>
          {i === 1 && " → "}
          <i style={{ background: hex }} />
          {hex}
        </span>
      )
    })
  }
  return (
    <div className="viewer-changes" role="status">
      <b>A → B</b>
      {changes === undefined ? (
        <LoaderCircle className="spin" size={14} />
      ) : changes === null ? (
        tr("版本信息不可用")
      ) : changes.length ? (
        changes.map(({ id, label, detail }, i) => (
          <span key={i}>
            #{id}　{label} <strong>{value(label, detail)}</strong>
          </span>
        ))
      ) : (
        tr("节点与参数相同")
      )}
    </div>
  )
}
