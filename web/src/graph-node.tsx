import { isNegativePrompt, tr, nodeLabel, useLanguage } from "./i18n.ts"
import { useEffect } from "react"
import { useUpdateNodeInternals, Handle, Position, type Node, type NodeProps } from "@xyflow/react"
import { Box, Image, Layers, SlidersHorizontal, Type, Scan, GripHorizontal } from "lucide-react"
import { isLink, type Graph, type Job } from "../../shared/types"
import { Media } from "./jobs"
import type { Idea } from "./ideas"
import { IdeaCover } from "./viewer"

const outputNames: Record<string, string[]> = {
  CheckpointLoaderSimple: ["MODEL", "CLIP", "VAE"],
  CLIPTextEncode: ["CONDITIONING"],
  EmptyLatentImage: ["LATENT"],
  KSampler: ["LATENT"],
  VAEDecode: ["IMAGE"],
  VAEEncode: ["LATENT"],
  LoadImage: ["IMAGE", "MASK"],
  ImageScale: ["IMAGE"],
  EmptyImage: ["IMAGE"],
  ImageInvert: ["IMAGE"],
  SaveImage: [],
  PreviewImage: [],
}
const colors: Record<string, string> = {
  MODEL: "#ba9bf9",
  CLIP: "#f5cb63",
  VAE: "#f28288",
  IMAGE: "#73bffc",
  LATENT: "#f393c1",
  CONDITIONING: "#f7ab6c",
  MASK: "#76ce89",
}
const palette: Record<string, [string, string, typeof Box]> = {
  CheckpointLoaderSimple: ["加载模型", "MODEL", Box],
  CLIPTextEncode: ["CLIP 文本编码", "CLIP", Type],
  KSampler: ["K 采样器", "LATENT", SlidersHorizontal],
  EmptyLatentImage: ["空 Latent", "LATENT", Layers],
  VAEDecode: ["VAE 解码", "VAE", Scan],
  SaveImage: ["保存图像", "IMAGE", Image],
}
export function nodeTitle(item: Graph[string]) {
  const type = item.class_type
  return nodeLabel(item._meta?.title || (Object.hasOwn(palette, type) ? palette[type][0] : type))
}
export function outputs(type: string, count = 0, declared?: string[]) {
  const list = declared ?? (Object.hasOwn(outputNames, type) ? outputNames[type] : undefined)
  return list ?? Array.from({ length: Math.min(64, Math.max(1, count)) }, (_, i) => "OUT " + i)
}
export const portColor = (name: string) => colors[name] || "#98b3ce"
export type Preview = { cover?: Idea; job?: Job }
export type BlockData = {
  item: Graph[string]
  ports: string[]
  links: Record<string, string>
  preview?: Preview
}
function Block({ id, data }: NodeProps<Node<BlockData>>) {
  useLanguage()
  const { item, ports, links, preview } = data
  const { class_type: type, inputs } = item
  const [, kind, Icon] = Object.hasOwn(palette, type) ? palette[type] : [type, "", GripHorizontal]
  const incoming = Object.keys(links)
  const index = preview?.job?.assets.findIndex((a) => a.nodeId === id) ?? -1
  const update = useUpdateNodeInternals()
  useEffect(() => update(id), [id, update, JSON.stringify(ports), JSON.stringify(incoming)])
  const values = Object.entries(inputs).filter(([, v]) => v !== null && !isLink(v))
  return (
    <div
      className="block-shell"
      data-prompt={
        type === "CLIPTextEncode"
          ? item._meta?.title && isNegativePrompt(item._meta.title)
            ? "negative"
            : "positive"
          : undefined
      }
    >
      <div className="block-head">
        <Icon size={16} color={portColor(kind)} />
        <strong className="cut">{nodeTitle(item)}</strong>
        <small>#{id}</small>
      </div>
      {Array.from({ length: Math.max(incoming.length, ports.length) }, (_, i) => (
        <div className="sockets" key={i}>
          {incoming[i] && (
            <>
              <Handle
                type="target"
                id={incoming[i]}
                position={Position.Left}
                style={{ background: portColor(links[incoming[i]]) }}
              />
              <span>{incoming[i]}</span>
            </>
          )}
          <div className="spacer" />
          {ports[i] && (
            <>
              <span>{ports[i]}</span>
              <Handle
                type="source"
                id={String(i)}
                position={Position.Right}
                style={{ background: portColor(ports[i]) }}
              />
            </>
          )}
        </div>
      ))}
      {values.length > 0 && (
        <div className="node-values">
          {values.slice(0, 9).map(([name, value]) =>
            name === "text" ? (
              <div className="node-prompt" key={name}>
                {String(value)}
              </div>
            ) : (
              <div className="widget" key={name}>
                <span>{name}</span>
                <b className="cut">{String(value) || tr("选择模型")}</b>
              </div>
            ),
          )}
        </div>
      )}
      {preview?.cover && (
        <div className="cover-preview">
          <IdeaCover idea={preview.cover} />
          <small>{tr("示例预览")}</small>
        </div>
      )}
      {preview?.job && index >= 0 && (
        <div className="nodrag">
          <Media job={preview.job} index={index} />
        </div>
      )}
    </div>
  )
}
export const nodeTypes = { block: Block }
