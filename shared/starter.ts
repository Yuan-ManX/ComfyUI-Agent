import { translator } from "./feedback.ts"
import { isLink, type Graph, type Options } from "./types.ts"

export function build(
  prompt: string,
  o: Options = { mode: "agent" },
  language?: import("./language.ts").Language,
): Graph {
  const say = translator(language)
  const g: Graph = {
    "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: o.checkpoint || "" } },
    "2": {
      class_type: "CLIPTextEncode",
      _meta: { title: say("正向提示词") },
      inputs: { text: prompt, clip: ["1", 1] },
    },
    "3": {
      class_type: "CLIPTextEncode",
      _meta: { title: say("负向提示词") },
      inputs: { text: o.negative ?? "low quality, blurry, watermark, text", clip: ["1", 1] },
    },
    "4": {
      class_type: "EmptyLatentImage",
      inputs: { width: o.width ?? 1024, height: o.height ?? 1024, batch_size: 1 },
    },
    "5": {
      class_type: "KSampler",
      inputs: {
        model: ["1", 0],
        positive: ["2", 0],
        negative: ["3", 0],
        latent_image: ["4", 0],
        seed: o.seed ?? Math.floor(Math.random() * 2 ** 32),
        steps: o.steps ?? 24,
        cfg: o.cfg ?? 7,
        sampler_name: "euler",
        scheduler: "normal",
        denoise: o.image ? 0.65 : 1,
      },
    },
    "6": { class_type: "VAEDecode", inputs: { samples: ["5", 0], vae: ["1", 2] } },
    "7": { class_type: "SaveImage", inputs: { images: ["6", 0], filename_prefix: "ComfyUI-Agent" } },
  }
  if (o.image) {
    g["8"] = { class_type: "LoadImage", inputs: { image: o.image } }
    g["9"] = {
      class_type: "ImageScale",
      inputs: {
        image: ["8", 0],
        width: o.width ?? 1024,
        height: o.height ?? 1024,
        upscale_method: "lanczos",
        crop: "center",
      },
    }
    g["4"] = { class_type: "VAEEncode", inputs: { pixels: ["9", 0], vae: ["1", 2] } }
  }
  return g
}

// The offline palette derives socket names from the same recipes the Agent uses.
// Detached nodes have no upstream values until the creator connects them.
export function offlineNodes() {
  const defaults: Record<string, Record<string, unknown>> = {
    EmptyImage: { width: 512, height: 512, batch_size: 1, color: 0 },
    ImageInvert: { image: null },
    PreviewImage: { images: null },
  }
  const options: Options = { mode: "agent", width: 512, height: 512, seed: 42, negative: "" }
  for (const recipe of [build("", options), build("", { ...options, image: "placeholder" })]) {
    for (const node of Object.values(recipe)) {
      if (Object.hasOwn(defaults, node.class_type)) continue
      defaults[node.class_type] = Object.fromEntries(
        Object.entries(node.inputs).map(([name, value]) => [
          name,
          isLink(value) ? null : name === "image" ? "" : value,
        ]),
      )
    }
  }
  return defaults
}
