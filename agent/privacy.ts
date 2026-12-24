import { homedir, hostname } from "node:os"
import type { Config } from "../api/config.ts"
import { type NodeInfo, declaredOutputs, portKind } from "./workflow.ts"
import type { Graph } from "../shared/types.ts"
import { Problem } from "../api/errors.ts"

const localPath =
  /(?:file:\/\/|\b[a-z]:[\\/]|\\\\[^\\\s]+\\|~[\\/]|\/(?:Users|home|root|private|Volumes|mnt|media|var|tmp|opt|etc|srv|run|data)\/)/i
const localHost =
  /\b(?:localhost|(?:127\.\d+|10\.\d+|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d+\.\d+)\b|\b(?:169\.254|0\.0)\.\d+\.\d+\b|\[?(?:fe[89ab][0-9a-f]|f[cd][0-9a-f]{2}):[0-9a-f:]+|\[::1\]/i
const credential =
  /(?:Bearer\s+\S+|(?:https?|postgres(?:ql)?|mysql|redis|mongodb(?:\+srv)?):\/\/[^\s/]+@|\b(?:AKIA|ASIA)[A-Z0-9]{16}|\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}\b|-----BEGIN [\w ]*PRIVATE KEY-----|(?:api[_-]?key|password|authorization|secret|token|cookie|passwd|access[_-]?key)["']?\s*[:=]\s*["']?[^\s"'}]+|\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|glpat-|hf_|npm_|AIza)[\w-]{16,}|data:[^,\s]*;base64,)/i
const file =
  /\.(?:safetensors|ckpt|gguf|pt|pth|onnx|png|webp|jpe?g|gif|mp4|wav|mp3|mov|flac|mkv|avi|webm|bin|sft|sqlite3?|db|pem|pfx)\b/i
const personal = /[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)+\b|\b(?:[0-9a-f]{2}:){5}[0-9a-f]{2}\b/i
const identities = [homedir(), process.cwd(), hostname()].filter((s) => s.length > 3)

export function sensitive(text: string, cfg: Config, allowMedia = false) {
  // Inspect escaped tool JSON, URL-encoded paths and mixed-width input without changing the request.
  const plain = text
    .normalize("NFKC")
    .replace(/%([0-9a-f]{2})|\\+u00([0-9a-f]{2})/gi, (_, a, b) =>
      String.fromCharCode(parseInt(a || b, 16)),
    )
    .replace(/\\+"/g, '"')
    .replace(/\\+\//g, "/")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
  return (
    localPath.test(plain) ||
    localHost.test(plain) ||
    credential.test(plain) ||
    (!allowMedia && (file.test(plain) || personal.test(plain))) ||
    [...identities, cfg.key, cfg.token].some(
      (v) => v && (plain.includes(v) || text.includes(JSON.stringify(v).slice(1, -1))),
    )
  )
}

export function blocked() {
  return new Problem(400, "检测到本地信息或敏感内容，已阻止本轮模型请求。请移除相关内容或使用本地指令。")
}

const privateField = /(?:api[_-]?key|password|authorization|secret|token|cookie|passwd|access[_-]?key)$/i
const assetField =
  /^(?:checkpoint|image|audio|video|filename_prefix|(?:ckpt|lora|vae|unet|clip\d*|model|control_net|style_model)_name|.*(?:path|file|directory|folder|filename|file_name|uri|url))$/i

// Aliases live for one turn. Each token is bound to one resource field.
export class AssetAliases {
  private byToken = new Map<string, { field: string; value: string }>()
  private ids = new Map<string, string>()
  private prefix = "asset-" + crypto.randomUUID().slice(0, 8) + "-"

  alias(field: string, value: string) {
    if (!value) return value
    if (field === "checkpoint") field = "ckpt_name"
    const key = JSON.stringify([field, value])
    let id = this.ids.get(key)
    if (!id) {
      id = this.prefix + (this.ids.size + 1)
      this.byToken.set(id, { field, value })
      this.ids.set(key, id)
    }
    return id
  }

  view(inputs: Record<string, unknown>) {
    return Object.fromEntries(
      Object.entries(inputs).map(([field, value]) => {
        if (privateField.test(field) && value) throw blocked()
        return [
          field,
          typeof value === "string" &&
          (assetField.test(field) || this.ids.has(JSON.stringify([field, value])))
            ? this.alias(field, value)
            : value,
        ]
      }),
    )
  }

  resolve(graph: Graph) {
    for (const node of Object.values(graph)) {
      for (const [field, value] of Object.entries(node.inputs)) {
        if (typeof value !== "string" || !/^asset-[a-f0-9]{8}-\d+$/.test(value)) continue
        const ref = this.byToken.get(value)
        if (!ref || ref.field !== field) throw blocked()
        node.inputs[field] = ref.value
      }
    }
    return graph
  }
}

// Installed nodes may enumerate local files, defaults and plugin metadata.
export function ports(info: NodeInfo) {
  const fields = (group: NodeInfo["input"]["optional"]) =>
    Object.fromEntries(
      Object.entries(group ?? {}).map(([name, spec]) => {
        const type = portKind(spec),
          rules = spec[1]
        const { min, max } = (rules || {}) as { min?: unknown; max?: unknown }
        return [
          name,
          [
            typeof type === "string" ? type : "COMBO",
            {
              min: typeof min === "number" ? min : undefined,
              max: typeof max === "number" ? max : undefined,
            },
          ],
        ]
      }),
    )
  return {
    input: { required: fields(info.input.required), optional: fields(info.input.optional) },
    output: declaredOutputs(info),
    output_node: info.output_node,
  }
}
