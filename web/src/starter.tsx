import { tr, currentLanguage } from "./i18n.ts"
import {
  LayoutGrid,
  Layers,
  Dices,
  Check,
  FlaskConical,
  Ratio,
  ScanSearch,
  Workflow,
  PencilLine,
  Maximize2,
  ChevronLeft,
  ChevronRight,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { IdeaCover, Viewer } from "./viewer"
import { ideas, type Idea } from "./ideas"
import { build } from "../../shared/starter"
import type { Session } from "../../shared/types"

const samples = ["orbit", "echo", "dusk", "tide"].map((id) => ideas.find((idea) => idea.id === id)!)
const sequence = [...samples, ...ideas.filter((item) => !samples.includes(item))]
export const initialIdea = sequence[0]
export function starterFor(idea: Idea, size?: [number, number], steps = 30) {
  const [width, height] = size ?? (idea.tile === undefined ? [1280, 720] : [1152, 768])
  const workflow: Session = {
    id: "sample-" + idea.id,
    title: idea.name,
    revision: 0,
    updated: 0,
    messages: [],
    graph: build(
      tr(idea.prompt),
      { mode: "agent", seed: idea.seed, steps, width, height },
      currentLanguage(),
    ),
  }
  return { idea, workflow, width, height, language: currentLanguage() }
}
type Props = {
  sample: ReturnType<typeof starterFor>
  select: (idea: Idea) => void
  edit: (id: string, field: string) => void
  choose: (text: string) => void
  check: () => void
  browse: () => void
}
export function Starter({ sample, select, choose, check, browse, edit }: Props) {
  const [preview, show] = useState(false)
  const index = sequence.indexOf(sample.idea)
  const next = (d: number) => select(sequence[(index + d + sequence.length) % sequence.length])
  const strip = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const list = strip.current
    const active = list?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
    if (!list || !active) return
    const center = () => {
      list.scrollLeft = active.offsetLeft - (list.clientWidth - active.offsetWidth) / 2
    }
    center()
    const observer = new ResizeObserver(center)
    observer.observe(list)
    return () => observer.disconnect()
  }, [index])
  return (
    <div className="greeting">
      <section
        className="sample-card"
        tabIndex={0}
        aria-label={tr("浏览示例")}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault()
            next(event.key === "ArrowLeft" ? -1 : 1)
          }
        }}
        onTouchStart={({ touches }) => {
          start.current = touches.length === 1 ? { x: touches[0].clientX, y: touches[0].clientY } : null
        }}
        onTouchEnd={({ changedTouches }) => {
          if (!start.current) return
          const dx = changedTouches[0].clientX - start.current.x
          const dy = changedTouches[0].clientY - start.current.y
          start.current = null
          if (Math.abs(dx) > Math.max(44, Math.abs(dy) * 1.5)) next(dx < 0 ? 1 : -1)
        }}
      >
        <IdeaCover key={sample.idea.id} idea={sample.idea} />
        <button className="enlarge" aria-label={tr("放大示例")} onClick={() => show(true)}>
          <Maximize2 size={15} />
        </button>
        <div>
          <small>
            <Workflow size={13} />
            {tr("示例工作流")}
          </small>
          <h2 aria-live="polite">{tr(sample.idea.name)}</h2>
          <nav className="cycle">
            <button aria-label={tr("上一张示例")} onClick={() => next(-1)}>
              <ChevronLeft size={16} />
            </button>
            <button aria-label={tr("下一张示例")} onClick={() => next(1)}>
              <ChevronRight size={16} />
            </button>
          </nav>
          <p>
            {tr("文生图 ·")} {Object.keys(sample.workflow.graph).length} {tr("个节点")}
          </p>
        </div>
      </section>
      <div className="film">
        <div className="thumbnails" ref={strip} role="group" aria-label={tr("切换示例")}>
          {sequence.map((item) => (
            <button
              key={item.id}
              onClick={() => select(item)}
              aria-pressed={sample.idea === item}
              title={tr(item.name)}
              aria-label={tr(item.name)}
            >
              <IdeaCover idea={item} />
              {sample.idea === item && <Check size={13} />}
            </button>
          ))}
        </div>
        <button onClick={browse} aria-label={tr("查看全部")} title={tr("查看全部")}>
          <LayoutGrid size={18} />
          <small>{sequence.length}</small>
        </button>
      </div>
      <button
        className="starter-prompt"
        onClick={() => choose(tr(sample.idea.prompt))}
        title={tr("编辑提示词")}
      >
        <span>{tr(sample.idea.prompt)}</span>
        <PencilLine size={15} />
      </button>
      {preview && (
        <Viewer
          items={sequence.map((idea) => ({ idea }))}
          start={index}
          close={() => show(false)}
          useIdea={(idea) => {
            if (idea !== sample.idea) select(idea)
            else choose(tr(idea.prompt))
          }}
        />
      )}
      <div className="sample-settings">
        <button
          onClick={() => edit("4", "width")}
          title={tr("调整图像宽度")}
          aria-label={tr("调整示例宽度")}
        >
          <Ratio size={14} />
          {sample.width} × {sample.height}
        </button>
        <button
          onClick={() => edit("5", "steps")}
          title={tr("调整采样步数")}
          aria-label={tr("调整示例步数")}
        >
          <Layers size={14} />
          {String(sample.workflow.graph["5"].inputs.steps)} {tr("步")}
        </button>
        <button
          onClick={() => edit("5", "seed")}
          title={tr("调整随机种子")}
          aria-label={tr("调整示例种子")}
        >
          <Dices size={14} />
          {sample.idea.seed}
        </button>
      </div>
      <div className="section-label">{tr("快捷操作")}</div>
      <div className="quick-list">
        <button
          onClick={() => choose(tr("改成 768×1024 竖构图，30 步"))}
          title={tr("改为竖图 768 × 1024")}
        >
          <Ratio />
          {tr("改为竖图")}
        </button>
        <button onClick={check}>
          <ScanSearch />
          {tr("检查工作流")}
        </button>
        <button onClick={() => choose("/demo")} title={tr("测试出图（无需模型）")}>
          <FlaskConical />
          {tr("测试出图")}
        </button>
      </div>
    </div>
  )
}
