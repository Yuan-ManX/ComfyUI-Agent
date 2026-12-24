import { nodeIdPattern } from "../shared/graph.ts"
import { planRepairs, incoming, inlineClasses, insertTransform } from "./wiring.ts"
import { samplingAssignments } from "../shared/sampling.ts"
import { composeOutput, outputCommand, outputPath, type OutputFields } from "../shared/output-edit.ts"
import { action, controlNames, readControls, type Action } from "../shared/controls.ts"
import { outputBranches, editImpact } from "../shared/branches.ts"
import { traceImpact } from "../shared/impact.ts"
import { batch, editNode } from "./node-ops.ts"
import { z } from "zod"
import { operation, pageOffset } from "./contracts.ts"
import type { Graph, Options } from "../shared/types.ts"
import type { RenderEngine } from "../api/services/render-engine.ts"
import { graph as graphSchema, dimension, sampleFields } from "../api/schema.ts"
import { AssetAliases, ports } from "./privacy.ts"
import { build, portKind, declaredOutputs } from "./workflow.ts"

export function createWorkflowTools(
  initial: Graph,
  o: Options,
  renderEngine: RenderEngine,
  preview?: (graph: Graph) => void,
  previous?: (revision?: number) => Graph | undefined,
  language?: import("../shared/language.ts").Language,
) {
  const assets = new AssetAliases()
  let draft = initial
  let proposal: Action | undefined
  const allowed = o.mode === "inspect" ? readControls : controlNames
  function nodeView(node: Graph[string]) {
    return { class_type: node.class_type, inputs: assets.view(node.inputs) }
  }
  function commit(value: unknown, details: Record<string, unknown> = {}) {
    if (proposal?.edit) return { pending: true, requiresUser: true }
    const before = draft
    draft = assets.resolve(graphSchema.parse(value))
    proposal = undefined
    preview?.(draft)
    const { changed, removed, outputs } = editImpact(before, draft)
    const visibleIds = (ids: string[]) => ids.filter((id) => nodeIdPattern.test(id)).slice(0, 20)
    return {
      ...details,
      changedNodes: visibleIds(changed),
      changedNodeCount: changed.length,
      removedNodes: visibleIds(removed),
      removedNodeCount: removed.length,
      affectedOutputs: outputs.slice(0, 20),
      affectedOutputCount: outputs.length,
    }
  }
  const read = [
    operation({
      name: "inspect_wiring",
      label: "检查输入连线",
      description:
        "List valid typed links entering a node. Supply field to also list installed transforms suitable for insert_node on that link. Offset pages through class names.",
      parameters: z.strictObject({
        id: z.string(),
        field: z.string().optional(),
        offset: pageOffset,
      }),
      async execute({ id, field, offset = 0 }) {
        const catalog = await renderEngine.catalog()
        const links = incoming(draft, catalog, id)
        if (!field) return { links }
        const link = links.find((l) => l.field === field)
        if (!link) return { error: "No compatible link. Check inspect_repairs." }
        const names = inlineClasses(catalog, link.type)
        return {
          link,
          classes: names.slice(offset, offset + 40),
          nextOffset: offset + 40 < names.length ? offset + 40 : null,
        }
      },
    }),
    operation({
      name: "inspect_repairs",
      label: "修复连线",
      description:
        "Inspect broken typed links on the current draft. Lists compatible upstream slots, previous wiring and downstream outputs. Use request_control repair for user review.",
      parameters: z.strictObject({ offset: pageOffset }),
      async execute({ offset = 0 }) {
        const report = planRepairs(
          draft,
          await renderEngine.catalog(),
          draft === initial ? previous?.() : initial,
        )
        return {
          truncated: report.truncated,
          nextOffset: offset + 5 < report.ports.length ? offset + 5 : null,
          ports: report.ports
            .slice(offset, offset + 5)
            .map((p) => ({ ...p, sources: p.sources.slice(0, 5), outputs: p.outputs.slice(0, 10) })),
        }
      },
    }),
    operation({
      name: "inspect_outputs",
      label: "分析输出分支",
      description:
        "List image output IDs, node counts, upstream sampler IDs and counts of changed nodes relative to the previous revision or pre-edit graph. Supply revision for an earlier snapshot's output IDs, kinds and counts only.",
      parameters: z.strictObject({ offset: pageOffset, revision: z.int().positive().optional() }),
      async execute({ offset = 0, revision }) {
        if (revision !== undefined) {
          const snapshot = previous?.(revision)
          if (!snapshot) return { error: "Choose an earlier revision in this conversation." }
          const branches = outputBranches(snapshot)
          return {
            revision,
            total: branches.length,
            outputs: branches
              .slice(offset, offset + 20)
              .map(({ id, kind, nodes }) => ({ id, kind, count: nodes.length })),
          }
        }
        const before = draft === initial ? previous?.() : initial
        const branches = outputBranches(draft, before)
        const routes = await renderEngine.imageRoutes()
        return {
          hasBaseline: !!before,
          total: branches.length,
          outputs: branches.slice(offset, offset + 20).map((b) => ({
            id: b.id,
            kind: b.kind,
            editableSampler: outputPath(draft, b.id, "sampling", routes)?.sampler,
            promptSides: (["positive", "negative"] as const).filter((side) =>
              outputPath(draft, b.id, side, routes),
            ),
            count: b.nodes.length,
            samplers: b.nodes
              .filter((id) => draft[id].class_type === "KSampler" && nodeIdPattern.test(id))
              .slice(0, 8),
            changed: b.changed.length,
          })),
        }
      },
    }),
    operation({
      name: "request_control",
      label: "提议工作台操作",
      description:
        "Propose one action for the user to review. Does not execute. Choose name from: " +
        allowed.join(", ") +
        ". For recall, pass an earlier revision and optionally its image output ID separated by a space, e.g. 2 7. This opens a branch import preview. For remix, suggest a short visual detail in arg to append to the last render's prompt, or omit it. The user selects and reviews the source locally in a separate conversation. Never request an image file. For variants, pass an image output ID to preview parallel image effects while preserving the original. For branch, pass one output ID from inspect_outputs to open its isolated editor for prompts and sampling settings. Do not edit the shared sampler or prompt. For run, use comma-separated image output IDs, changed, or omit arg to run all. For focus use the numeric node ID in arg, for restore a version number. For native use a short command search term. Never send file names.",
      parameters: z.strictObject({ name: z.string(), arg: z.string().optional() }),
      async execute({ name, arg }) {
        if (proposal?.edit) return { pending: true, requiresUser: true }
        const request = action(name, arg)
        if (!request || !allowed.includes(request.name))
          return { error: "Unavailable action or argument" }
        if (request.name === "recall" && request.arg) {
          const [version, id] = request.arg.split(" ")
          const snapshot = previous?.(Number(version))
          if (!snapshot || (id && !outputBranches(snapshot).some((b) => b.id === id)))
            return { error: "Check the revision and output with inspect_outputs" }
        }
        if (
          request.name === "branch" &&
          !outputPath(draft, request.arg!, "sampling", await renderEngine.imageRoutes())
        )
          return { error: "Choose an editable output from inspect_outputs" }
        if (request.name === "variants" && !outputBranches(draft).some((b) => b.id === request.arg))
          return { error: "Choose one output ID from inspect_outputs" }
        if (request.name === "focus" && !Object.hasOwn(draft, request.arg!))
          return { error: "Unknown node" }
        if (request.name === "run" && request.arg && request.arg !== "changed") {
          const ids = new Set(outputBranches(draft).map((b) => b.id))
          if (request.arg.split(",").some((id) => !ids.has(id)))
            return { error: "Select an image output from inspect_outputs" }
        }
        proposal = request
        return { pending: true, requiresUser: true }
      },
    }),
    operation({
      name: "engine_status",
      label: "检查内置引擎",
      description: "Get engine readiness without device or account details.",
      parameters: z.strictObject({}),
      async execute() {
        const { online, phase } = await renderEngine.status()
        return { online, phase }
      },
    }),
    operation({
      name: "inspect_branch",
      label: "追踪下游节点",
      description:
        "Trace direct dependencies, descendants and endpoints by node ID before editing a branch.",
      parameters: z.strictObject({ id: z.string() }),
      async execute({ id }) {
        return traceImpact(draft, [id])
      },
    }),
    operation({
      name: "input_choices",
      label: "查询节点可选值",
      description:
        "List opaque values for a COMBO input of an installed class, including model loaders. Use the selected token as the value for that input only. Offset is zero based.",
      parameters: z.strictObject({
        type: z.string(),
        field: z.string(),
        offset: pageOffset,
      }),
      async execute({ type, field, offset = 0 }) {
        const values = await renderEngine.choices(type, field)
        return {
          total: values.length,
          options: values.slice(offset, offset + 50).map((value) => assets.alias(field, value)),
        }
      },
    }),
    operation({
      name: "read_graph",
      label: "读取工作流",
      description:
        "Get the current API graph or one node. Large graphs return {nodes,nextOffset}; continue using offset until null.",
      parameters: z.strictObject({
        id: z.string().optional(),
        offset: pageOffset,
      }),
      async execute({ id, offset = 0 }) {
        if (id) return Object.hasOwn(draft, id) ? nodeView(draft[id]) : null
        const entries = Object.entries(draft)
        const nodes: Record<string, unknown> = Object.create(null)
        let cursor = offset,
          size = 0
        while (cursor < entries.length) {
          const [key, node] = entries[cursor]
          const view = nodeView(node)
          const length = JSON.stringify([key, view]).length
          if (size + length > 9600 && cursor > offset) break
          nodes[key] = length > 9600 ? { class_type: node.class_type, large: true } : view
          cursor++
          size += length
        }
        return !offset && cursor === entries.length
          ? nodes
          : { nodes, nextOffset: cursor < entries.length ? cursor : null }
      },
    }),
    operation({
      name: "models",
      label: "查询模型",
      description: "List temporary checkpoint IDs for ckpt_name.",
      parameters: z.strictObject({}),
      async execute() {
        return (await renderEngine.models()).map((name) => assets.alias("ckpt_name", name))
      },
    }),
    operation({
      name: "nodes",
      label: "检索节点",
      description:
        "Get a class definition or search installed nodes by substring. Use empty query with produces and/or accepts (e.g. LATENT, IMAGE) to find compatible classes.",
      parameters: z.strictObject({
        query: z.string(),
        produces: z.string().optional(),
        accepts: z.string().optional(),
        offset: pageOffset,
      }),
      async execute({ query, produces, accepts, offset = 0 }) {
        const c = await renderEngine.catalog()
        return !produces && !accepts && Object.hasOwn(c, query)
          ? ports(c[query])
          : Object.keys(c)
              .filter((k) => {
                if (!k.toLowerCase().includes(query.toLowerCase())) return false
                if (
                  produces &&
                  !declaredOutputs(c[k])?.some((kind) => kind.split(",").includes(produces))
                )
                  return false
                const { required, optional } = c[k].input
                return (
                  !accepts ||
                  Object.values({ ...optional, ...required }).some((spec) => {
                    const t = portKind(spec)
                    return typeof t === "string" && t.split(",").includes(accepts)
                  })
                )
              })
              .slice(offset, offset + 100)
      },
    }),
    operation({
      name: "validate",
      label: "校验工作流",
      description: "Check draft links, cycles, required ports and nodes against the built-in engine.",
      parameters: z.strictObject({}),
      async execute() {
        return renderEngine.diagnose(draft)
      },
    }),
    operation({
      name: "queue",
      label: "查询任务队列",
      description: "Count running and queued render jobs.",
      parameters: z.strictObject({}),
      async execute() {
        const q = await renderEngine.queue()
        return { running: q.queue_running.length, pending: q.queue_pending.length }
      },
    }),
  ]
  const write = [
    operation({
      name: "preview_output_edit",
      label: "单独编辑输出",
      description:
        "Preview all requested changes for a single image output together. Pass only changed positive and negative prompts, steps, cfg or seed. Set variation=true to preserve the original and add a new output with the same processing chain. Shared nodes are isolated. Stop editing and wait for review.",
      parameters: z.strictObject({
        output: z.string().min(1).max(100),
        variation: z.boolean().optional(),
        positive: z.string().trim().min(1).optional(),
        negative: z.string().trim().min(1).optional(),
        ...sampleFields,
      }),
      async execute({ output, positive, negative, variation, ...sampling }) {
        proposal = undefined
        const fields: OutputFields = {}
        if (positive) fields.positive = positive
        if (negative) fields.negative = negative
        if (Object.keys(sampling).length) fields.sampling = samplingAssignments(sampling)
        const edit = composeOutput(output, fields, variation)
        if (outputCommand(edit).length > 12000) return { error: "Edit too long" }
        const plan = await renderEngine.reviewOutput(draft, edit)
        if (!plan.graph) return { error: plan.error }
        proposal = { name: "branch", arg: output, edit }
        return {
          pending: true,
          requiresUser: true,
          output: plan.output,
          ...(variation && { source: output }),
          splitNodes: plan.copies.length,
        }
      },
    }),
    operation({
      name: "insert_node",
      label: "插入处理节点",
      description:
        "Insert a transform from inspect_wiring before one connected input. Keeps other consumers intact. Uses declared numeric and boolean defaults. Returns the new node ID for further editing.",
      parameters: z.strictObject({ id: z.string(), field: z.string(), type: z.string() }),
      async execute({ id, field, type }) {
        const plan = insertTransform(draft, await renderEngine.catalog(), id, field, type)
        if (!plan) return { error: "Incompatible or ambiguous transform. Check inspect_wiring." }
        return commit(plan.draft, { inserted: plan.id, source: plan.source, target: id, field })
      },
    }),
    operation({
      name: "batch_edit",
      label: "批量编辑节点",
      description:
        "Apply up to 50 commands atomically as a JSON array string. Supported: /copy id newId, /disconnect id field, /set id field JSON, /connect source slot target field, /add id Class JSON, /remove id. Leave no new validation issues.",
      parameters: z.strictObject({ commands: z.string() }),
      async execute({ commands }) {
        const next = assets.resolve(batch(draft, JSON.parse(commands)))
        if (!(await renderEngine.reviewChange(draft, next)).accepted)
          return { error: "Invalid batch, draft unchanged" }
        return commit(next)
      },
    }),
    operation({
      name: "create_workflow",
      label: "搭建工作流",
      description:
        "Create a standard checkpoint workflow. Uses attached image automatically, honors user controls.",
      parameters: z.strictObject({
        prompt: z.string().min(1),
        negative: z.string().optional(),
        width: dimension,
        height: dimension,
      }),
      async execute({ prompt, width, height, negative }) {
        return commit(
          build(
            prompt,
            {
              width,
              height,
              negative,
              ...o,
              checkpoint: o.checkpoint || (await renderEngine.choose()),
            },
            language,
          ),
        )
      },
    }),
    operation({
      name: "edit_input",
      label: "修改节点参数",
      description: 'Set or connect one input. value is a JSON-encoded literal or ["sourceId",0].',
      parameters: z.strictObject({ id: z.string(), field: z.string(), value: z.string() }),
      async execute({ id, field, value }) {
        return commit(editNode(draft, { kind: "set", id, field, value: JSON.parse(value) }))
      },
    }),
    operation({
      name: "add_node",
      label: "添加节点",
      description:
        "Insert a node with unused id, exact class name and JSON object string inputs. Check nodes first.",
      parameters: z.strictObject({ id: z.string(), type: z.string(), inputs: z.string() }),
      async execute({ id, type, inputs }) {
        return commit(editNode(draft, { kind: "add", id, type, inputs: JSON.parse(inputs) }))
      },
    }),
    operation({
      name: "remove_node",
      label: "移除节点",
      description: "Remove one node and clear its downstream links. Reconnect required inputs.",
      parameters: z.strictObject({ id: z.string() }),
      async execute({ id }) {
        return commit(editNode(draft, { kind: "remove", id }))
      },
    }),
    operation({
      name: "replace_graph",
      label: "重组节点与连接",
      description:
        "Write full API format JSON string for custom layouts, adding/removing nodes or rewiring.",
      parameters: z.strictObject({ json: z.string() }),
      async execute({ json }) {
        const next = graphSchema.parse(JSON.parse(json))
        // Titles stay local and survive a model rewrite of the same nodes.
        for (const [key, node] of Object.entries(next)) {
          const before = draft[key]
          if (before?.class_type === node.class_type && before._meta) node._meta = before._meta
        }
        return commit(next)
      },
    }),
  ]
  return {
    controls: assets.view(o),
    proposal: () => proposal,
    tools: o.mode === "inspect" ? read : [...read, ...write],
    changes: () => (draft === initial ? undefined : draft),
  }
}
