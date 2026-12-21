import { tr, nodeLabel } from "./i18n.ts"
import { useEffect, useRef, useState } from "react"
import {
  Box,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Image,
  Layers,
  Scan,
  Search,
  SlidersHorizontal,
  Type,
  Workflow,
} from "lucide-react"
import { isLink, type Graph } from "../../shared/types"

const glyphs: Record<string, [typeof Box, string, string]> = {
  CheckpointLoaderSimple: [Box, "#bda2ff", "加载模型"],
  CLIPTextEncode: [Type, "#70dbbc", "文本编码"],
  EmptyLatentImage: [Layers, "#f5aece", "空 Latent"],
  KSampler: [SlidersHorizontal, "#86bcff", "K 采样器"],
  VAEDecode: [Scan, "#fabc89", "VAE 解码"],
  SaveImage: [Image, "#83d9ee", "保存图像"],
}
export function describeNode(node: Graph[string]) {
  const type = node.class_type
  const [Icon, color, label] = Object.hasOwn(glyphs, type) ? glyphs[type] : [Workflow, "#94a6bb", type]
  const name = node._meta?.title || label
  return { Icon, color: name === "负向提示词" ? "#fa92ad" : color, name: nodeLabel(name) }
}

type Props = {
  graph: Graph
  selected: string
  pick: (id: string) => void
  disabled?: boolean
}
export function NodeList({
  graph,
  selected,
  pick,
  disabled,
  search = false,
}: Props & { search?: boolean }) {
  const [filter, setFilter] = useState("")
  const list = useRef<HTMLDivElement>(null)
  const query = filter.trim().toLowerCase()
  const rows = Object.entries(graph).flatMap(([id, node]) => {
    const type = node.class_type
    const { Icon, color, name } = describeNode(node)
    if (query && !("#" + id + " " + type + " " + name).toLowerCase().includes(query)) return []
    return [
      <button
        key={id}
        type="button"
        title={"#" + id + " " + type}
        aria-pressed={id === selected}
        disabled={disabled}
        onClick={() => pick(id)}
      >
        <Icon size={15} color={color} />
        <span className="cut">{name}</span>
        {search && type !== name && <em className="cut">{type}</em>}
        <small>#{id}</small>
        {search && <ChevronRight size={14} />}
      </button>,
    ]
  })
  useEffect(() => {
    if (list.current) {
      const active = !query && list.current.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      list.current.scrollTop = active ? active.offsetTop - list.current.clientHeight / 2 : 0
    }
  }, [selected, query])
  return (
    <div
      className="node-browser"
      onKeyDown={(e) => {
        if (!search || e.nativeEvent.isComposing) return
        const buttons = Array.from(list.current!.querySelectorAll("button"))
        if (!buttons.length) return
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
        if (e.key === "Enter" && current === -1) {
          e.preventDefault()
          buttons[0].click()
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault()
          const i = current + (e.key === "ArrowUp" ? -1 : 1)
          if (i < 0) e.currentTarget.querySelector("input")?.focus()
          else buttons[i % buttons.length].focus()
        }
      }}
    >
      {search && (
        <label>
          <Search size={15} />
          <input
            autoFocus
            value={filter}
            aria-label={tr("搜索工作流节点")}
            placeholder={tr("搜索节点名称、类型或编号")}
            onChange={(e) => setFilter(e.target.value)}
          />
          <small>{rows.length}</small>
        </label>
      )}
      <div ref={list}>{rows.length ? rows : <p>{tr("没有匹配的节点")}</p>}</div>
    </div>
  )
}
export function Outline(props: Props & { fit: () => void }) {
  const [open, toggle] = useState(true)
  return (
    <section className="outline-panel">
      <div>
        <button aria-expanded={open} onClick={() => toggle(!open)}>
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {tr("工作流节点")}
          <small>{Object.keys(props.graph).length}</small>
        </button>
        <button
          className="icon"
          title={tr("居中显示所有节点")}
          aria-label={tr("居中显示所有节点")}
          disabled={props.disabled}
          onClick={props.fit}
        >
          <Crosshair size={15} />
        </button>
      </div>
      {open && <NodeList {...props} />}
    </section>
  )
}

// Show one hop at a time, including multiple sockets connected to the same node.
export function Connections({ graph, selected, pick, disabled }: Props) {
  type Link = { id: string; port: string; slot: number }
  const inputs: Link[] = [],
    outputs: Link[] = []
  for (const [id, node] of Object.entries(graph)) {
    for (const [port, link] of Object.entries(node.inputs)) {
      if (!isLink(link) || !Object.hasOwn(graph, link[0])) continue
      if (id === selected) inputs.push({ id: link[0], port, slot: link[1] })
      if (link[0] === selected) outputs.push({ id, port, slot: link[1] })
    }
  }
  const { Icon, color, name } = describeNode(graph[selected])
  return (
    <div className="connections">
      <div className="connection-head">
        <Icon size={16} color={color} />
        <span className="cut">{name}</span>
        <small>#{selected}</small>
      </div>
      {[inputs, outputs].map((links, side) => (
        <div key={side}>
          <strong>
            {side ? tr("输出到") : tr("输入来自")}　{links.length}
          </strong>
          {!links.length && <small>{tr("无连线")}</small>}
          {links.map(({ id, port, slot }) => {
            const { Icon, color, name } = describeNode(graph[id])
            return (
              <button
                key={JSON.stringify([id, port, slot])}
                onClick={() => pick(id)}
                disabled={disabled}
                aria-label={tr("定位节点 #") + id + " " + port}
                title={"#" + id + " " + name + " · " + port}
              >
                <Icon size={14} color={color} />
                <span className="cut">{name}</span>
                <small>#{id}</small>
                <code className="cut">
                  {slot} → {port}
                </code>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}
