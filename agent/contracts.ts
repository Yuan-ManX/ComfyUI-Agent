import { z } from "zod"
import { Problem } from "../api/errors.ts"

export const pageOffset = z.int().nonnegative().optional()

// Tool discovery and execution use the same schema, without coercing model inputs.
export function operation<S extends z.ZodObject>(tool: {
  name: string
  label: string
  description: string
  parameters: S
  execute: (input: z.output<S>) => Promise<unknown>
}) {
  const { execute, parameters, ...definition } = tool
  const schema = z.toJSONSchema(parameters, { target: "draft-7" })
  delete schema.$schema
  function prepare(input: unknown) {
    const parsed = parameters.safeParse(input)
    if (!parsed.success) throw new Problem(422, "工具参数无效，原工作流已保留。")
    return async () => {
      const text = JSON.stringify(await execute(parsed.data))
      return text.length <= 10000
        ? text
        : JSON.stringify({ error: "Result too large. Narrow the query or read individual nodes." })
    }
  }
  return { ...definition, parameters: schema, prepare }
}
export type Operation = ReturnType<typeof operation>

// The engine supplies bounds for each widget. Links and enumerated choices have separate rules.
export function validSetting(
  kind: unknown,
  limits: { min?: number; max?: number } | undefined,
  value: unknown,
) {
  if (kind === "BOOLEAN") return typeof value === "boolean"
  if (kind === "STRING") return typeof value === "string"
  if (kind !== "INT" && kind !== "FLOAT") return true
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    (kind === "INT" && !Number.isInteger(value))
  )
    return false
  return value >= (limits?.min ?? -Infinity) && value <= (limits?.max ?? Infinity)
}
