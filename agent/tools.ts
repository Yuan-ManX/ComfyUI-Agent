import { editNode } from "./node-ops.ts"
import type { AgentTool } from "@earendil-works/pi-agent-core"
import { obj, str, opt, int } from "@earendil-works/pi-schema"
import type { Graph, Options } from "../shared/types.ts"
import type { Comfy } from "../api/services/comfy.ts"
import { graph as graphSchema } from "../api/schema.ts"
import { References, ports } from "./privacy.ts"
import { build } from "./workflow.ts"

function result(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value).slice(0, 10000) }],
    details: {},
  }
}
export function workspace(initial: Graph, o: Options, comfy: Comfy, preview?: (graph: Graph) => void) {
  const refs = new References()
  let draft = initial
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
      name: "read_graph",
      label: "读取工作流",
      description: "Get the current ComfyUI API graph, optionally a single node.",
      parameters: obj({ id: opt(str()) }),
      async execute(_, { id }) {
        if (id) return result(Object.hasOwn(draft, id) ? nodeView(draft[id]) : null)
        return result(
          Object.fromEntries(Object.entries(draft).map(([key, node]) => [key, nodeView(node)])),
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
      parameters: obj({ query: str() }),
      async execute(_, { query }) {
        const c = await comfy.catalog()
        return result(
          Object.hasOwn(c, query)
            ? ports(c[query])
            : Object.keys(c)
                .filter((k) => k.toLowerCase().includes(query.toLowerCase()))
                .slice(0, 100),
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
    tools: o.mode === "inspect" ? read : [...read, ...write],
    changes: () => (draft === initial ? undefined : draft),
  }
}
