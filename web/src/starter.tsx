import { ArrowUpRight, ChevronRight, FlaskConical, Ratio, ScanSearch, Workflow } from "lucide-react"
import { ideas, type Idea } from "./ideas"
import { build } from "../../agent/workflow"
import type { Session } from "../../shared/types"

const samples = ["orbit", "echo", "dusk", "tide"].map((id) => ideas.find((idea) => idea.id === id)!)
export const initialIdea = samples[0]
export function starterFor(idea: Idea, size?: [number, number], steps = 30) {
  const [width, height] = size ?? (idea.tile === undefined ? [1280, 720] : [1152, 768])
  const workflow: Session = {
    id: "sample-" + idea.id,
    title: idea.name,
    revision: 0,
    updated: 0,
    messages: [],
    graph: build(idea.prompt, { mode: "agent", seed: idea.seed, steps, width, height }),
  }
  return { idea, workflow, width, height }
}
// Gallery images are stored in two 2×2 sheets.
export function IdeaCover({ idea }: { idea: Idea }) {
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
      preserveAspectRatio="xMidYMid slice"
    >
      <image href={tile < 4 ? "/gallery.webp" : "/gallery2.webp"} width="1536" height="1024" />
    </svg>
  )
}
type Props = {
  sample: ReturnType<typeof starterFor>
  select: (idea: Idea) => void
  choose: (text: string) => void
  check: () => void
  browse: () => void
}
export function Starter({ sample, select, choose, check, browse }: Props) {
  return (
    <div className="greeting">
      <section className="sample-card">
        <IdeaCover idea={sample.idea} />
        <div>
          <small>
            <Workflow size={13} />
            示例工作流
          </small>
          <h2>{sample.idea.name}</h2>
          <p>
            文生图 · 7 个节点 · {sample.width} × {sample.height}
          </p>
        </div>
      </section>
      <div className="section-label">快捷操作</div>
      <div className="quick-list">
        <button onClick={() => choose("改成 768×1024 竖构图，30 步")}>
          <Ratio />
          改为竖图 · 768 × 1024
          <ArrowUpRight />
        </button>
        <button onClick={check}>
          <ScanSearch />
          检查工作流
          <ArrowUpRight />
        </button>
        <button onClick={() => choose("/demo")}>
          <FlaskConical />
          创建测试图（无需模型）
          <ArrowUpRight />
        </button>
      </div>
      <div className="section-label">
        切换示例
        <button onClick={browse}>
          查看全部
          <ChevronRight size={14} />
        </button>
      </div>
      <div className="thumbnails">
        {samples
          .filter((i) => i.id !== sample.idea.id)
          .slice(0, 3)
          .map((i) => (
            <button key={i.id} onClick={() => select(i)} title={i.prompt}>
              <img src={"/" + i.id + ".webp"} style={{ objectPosition: i.focus }} alt="" />
              <span>{i.name}</span>
            </button>
          ))}
      </div>
    </div>
  )
}
