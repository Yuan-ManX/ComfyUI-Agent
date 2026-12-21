import { fitsWorkflow } from "../shared/graph.ts"
import { languages } from "../shared/language.ts"
import { z } from "zod"
export const key = z
  .string()
  .min(1)
  .max(160)
  .refine((k) => !["__proto__", "prototype", "constructor"].includes(k))
export const id = z.uuid()
export const revision = z.int().nonnegative()
const dimension = z.int().min(64).max(4096).multipleOf(8)
export const options = z.strictObject({
  mode: z.enum(["agent", "inspect"]).default("agent"),
  width: dimension.optional(),
  height: dimension.optional(),
  steps: z.int().min(1).max(150).optional(),
  cfg: z.number().min(0).max(30).optional(),
  seed: z.int().nonnegative().optional(),
  checkpoint: z.string().trim().min(1).max(400).optional(),
  negative: z.string().max(3000).optional(),
  image: z
    .string()
    .regex(/^comfy-agent\/[a-f0-9-]+\.(png|jpeg|webp)$/)
    .optional(),
})
export const graph = z
  .record(
    key,
    z.object({
      class_type: key,
      inputs: z.record(key, z.unknown()),
      _meta: z.object({ title: z.string().optional() }).optional(),
    }),
  )
  .refine(fitsWorkflow, "请使用包含 1–500 个节点且小于 500k 字符的 ComfyUI API 格式 JSON")
export const jobId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)

export const turn = z.strictObject({
  language: z.enum(Object.keys(languages) as (keyof typeof languages)[]).optional(),
  text: z.string().trim().min(1).max(12000),
  revision,
  initialGraph: graph.optional(),
  selected: z
    .string()
    .regex(/^\d{1,16}$/)
    .optional(),
  options: options.default({ mode: "agent" }),
})
