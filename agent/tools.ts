import { action, controlNames, readControls, type Action } from "../shared/controls.ts"
import { traceImpact } from "../shared/impact.ts"
import { batch, editNode } from "./node-ops.ts"
import type { AgentTool } from "@earendil-works/pi-agent-core"
import { obj, str, opt, int } from "@earendil-works/pi-schema"
import type { Graph, Options } from "../shared/types.ts"
import type { Comfy } from "../api/services/comfy.ts"
import { graph as graphSchema } from "../api/schema.ts"
import { References, ports } from "./privacy.ts"
import { build } from "./workflow.ts"

function result(value: unknown) {
  const encoded = JSON.stringify(value)
  return {
    content: [
      {
        type: "text" as const,
        text:
          encoded.length <= 10000
            ? encoded
            : JSON.stringify({ error: "Result too large. Narrow the query or read individual nodes." }),
      },
    ],
    details: {},
  }
}
export function workspace(initial: Graph, o: Options, comfy: Comfy, preview?: (graph: Graph) => void) {
  const refs = new References()
  let draft = initial
  let proposal: Action | undefined
  const allowed = o.mode === "inspect" ? readControls : controlNames
  function nodeView(node: Graph[string]) {
    return { class_type: node.class_type, inputs: refs.view(node.inputs) }
  }
  function commit(value: unknown) {
    draft = refs.resolve(graphSchema.parse(value))
    preview?.(draft)
    return result({ nodes: Object.keys(draft), message: "草稿已修改，请检查" })
  }
  const read: AgentTool<any>[] = [
    {
      name: "request_control",
      label: "提议工作台操作",
      description:
        "Propose one action for the user to review. Does not execute. Choose name from: " +
        allowed.join(", ") +
        ". For focus use the numeric node ID in arg, for restore a version number. For native use a short command search term. Never send file names.",
      parameters: obj({ name: str(), arg: opt(str()) }),
      async execute(_, { name, arg }) {
        const request = action(name, arg)
        if (!request || !allowed.includes(request.name))
          return result({ error: "Unavailable action or argument" })
        if (request.name === "focus" && !Object.hasOwn(draft, request.arg!))
          return result({ error: "Unknown node" })
        proposal = request
        return result({ pending: true, requiresUser: true })
      },
    },
    {
      name: "engine_status",
      label: "检查内置引擎",
      description: "Get engine readiness without device or account details.",
      parameters: obj({}),
      async execute() {
        const { online, phase } = await comfy.status()
        return result({ online, phase })
      },
    },
    {
      name: "inspect_branch",
      label: "追踪下游节点",
      description:
        "Trace direct dependencies, descendants and endpoints by node ID before editing a branch.",
      parameters: obj({ id: str() }),
      async execute(_, { id }) {
        return result(traceImpact(draft, [id]))
      },
    },
    {
      name: "input_choices",
      label: "查询节点可选值",
      description:
        "List opaque values for a COMBO input of an installed class, including model loaders. Use the selected token as the value for that input only. Offset is zero based.",
      parameters: obj({ type: str(), field: str(), offset: opt(int({ minimum: 0 })) }),
      async execute(_, { type, field, offset = 0 }) {
        const values = await comfy.choices(type, field)
        return result({
          total: values.length,
          options: values.slice(offset, offset + 50).map((value) => refs.alias(field, value)),
        })
      },
    },
    {
      name: "read_graph",
      label: "读取工作流",
      description:
        "Get the current API graph or one node. Large graphs return {nodes,nextOffset}; continue using offset until null.",
      parameters: obj({ id: opt(str()), offset: opt(int({ minimum: 0 })) }),
      async execute(_, { id, offset = 0 }) {
        if (id) return result(Object.hasOwn(draft, id) ? nodeView(draft[id]) : null)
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
        return result(
          !offset && cursor === entries.length
            ? nodes
            : { nodes, nextOffset: cursor < entries.length ? cursor : null },
        )
      },
    },
    {
      name: "models",
      label: "查询模型",
      description: "List temporary checkpoint IDs for ckpt_name.",
      parameters: obj({}),
      async execute() {
        return result((await comfy.models()).map((name) => refs.alias("ckpt_name", name)))
      },
    },
    {
      name: "nodes",
      label: "检索节点",
      description:
        "Get node definition by exact class, otherwise search installed classes by substring.",
      parameters: obj({ query: str(), offset: opt(int({ minimum: 0 })) }),
      async execute(_, { query, offset = 0 }) {
        const c = await comfy.catalog()
        return result(
          Object.hasOwn(c, query)
            ? ports(c[query])
            : Object.keys(c)
                .filter((k) => k.toLowerCase().includes(query.toLowerCase()))
                .slice(offset, offset + 100),
        )
      },
    },
    {
      name: "validate",
      label: "校验工作流",
      description: "Check draft links, cycles, required ports and nodes against the built-in engine.",
      parameters: obj({}),
      async execute() {
        return result(await comfy.diagnose(draft))
      },
    },
    {
      name: "queue",
      label: "查询任务队列",
      description: "Get ComfyUI active and pending counts.",
      parameters: obj({}),
      async execute() {
        const q = await comfy.queue()
        return result({ running: q.queue_running.length, pending: q.queue_pending.length })
      },
    },
  ]
  const write: AgentTool<any>[] = [
    {
      name: "batch_edit",
      label: "批量编辑节点",
      description:
        "Apply up to 50 commands atomically as a JSON array string. Supported: /copy id newId, /disconnect id field, /set id field JSON, /connect source slot target field, /add id Class JSON, /remove id. Leave no new validation issues.",
      parameters: obj({ commands: str() }),
      async execute(_, { commands }) {
        const next = refs.resolve(batch(draft, JSON.parse(commands)))
        const before = new Set((await comfy.diagnose(draft)).issues)
        if ((await comfy.diagnose(next)).issues.some((v) => !before.has(v)))
          return result({ error: "Invalid batch, draft unchanged" })
        return commit(next)
      },
    },
    {
      name: "create_workflow",
      label: "搭建工作流",
      description:
        "Create a standard checkpoint workflow. Uses attached image automatically, honors user controls.",
      parameters: obj({
        prompt: str({ minLength: 1 }),
        negative: opt(str()),
        width: opt(int({ minimum: 64, maximum: 4096, multipleOf: 8 })),
        height: opt(int({ minimum: 64, maximum: 4096, multipleOf: 8 })),
      }),
      async execute(_, { prompt, width, height, negative }) {
        return commit(
          build(prompt, {
            width,
            height,
            negative,
            ...o,
            checkpoint: o.checkpoint || (await comfy.choose()),
          }),
        )
      },
    },
    {
      name: "edit_input",
      label: "修改节点参数",
      description: 'Set or connect one input. value is a JSON-encoded literal or ["sourceId",0].',
      parameters: obj({ id: str(), field: str(), value: str() }),
      async execute(_, { id, field, value }) {
        return commit(editNode(draft, { kind: "set", id, field, value: JSON.parse(value) }))
      },
    },
    {
      name: "add_node",
      label: "添加节点",
      description:
        "Insert a node with unused id, exact class name and JSON object string inputs. Check nodes first.",
      parameters: obj({ id: str(), type: str(), inputs: str() }),
      async execute(_, { id, type, inputs }) {
        return commit(editNode(draft, { kind: "add", id, type, inputs: JSON.parse(inputs) }))
      },
    },
    {
      name: "remove_node",
      label: "移除节点",
      description: "Remove one node and clear its downstream links. Reconnect required inputs.",
      parameters: obj({ id: str() }),
      async execute(_, { id }) {
        return commit(editNode(draft, { kind: "remove", id }))
      },
    },
    {
      name: "replace_graph",
      label: "重组节点与连接",
      description:
        "Write full API format JSON string for custom layouts, adding/removing nodes or rewiring.",
      parameters: obj({ json: str() }),
      async execute(_, { json }) {
        const next = graphSchema.parse(JSON.parse(json))
        // Titles stay local and survive a model rewrite of the same nodes.
        for (const [key, node] of Object.entries(next)) {
          const before = draft[key]
          if (before?.class_type === node.class_type && before._meta) node._meta = before._meta
        }
        return commit(next)
      },
    },
  ]
  return {
    controls: refs.view(o),
    proposal: () => proposal,
    tools: o.mode === "inspect" ? read : [...read, ...write],
    changes: () => (draft === initial ? undefined : draft),
  }
}
