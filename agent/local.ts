import { nodeIdPattern } from "../shared/graph.ts"
import { outputRequest } from "../shared/output-edit.ts"
import { translator, issueText } from "../shared/feedback.ts"
import { traceImpact, impactNode } from "../shared/impact.ts"
import { planSampling, samplingRequest, samplerIds, samplingIntent } from "../shared/sampling.ts"
import { command, batch } from "./node-ops.ts"
import { engineLabels, isLink, type Graph, type Turn } from "../shared/types.ts"
import { options } from "../api/schema.ts"
import { Problem } from "../api/errors.ts"
import type { RenderEngine } from "../api/services/render-engine.ts"
import { insertTransform, planVariants } from "./wiring.ts"
import { build } from "./workflow.ts"

function impactReply(graph: Graph, id: string, say: ReturnType<typeof translator>) {
  if (!id) return say("请输入节点编号，例如 /impact 5。")
  if (!Object.hasOwn(graph, id)) return say("找不到这个节点，请在画布上确认编号。")
  const { direct, downstream, ends } = traceImpact(graph, [id])
  if (!downstream.length) return say("节点 #{0} 没有连接到其他下游节点。", id)
  const labels = (ids: string[]) =>
    ids
      .slice(0, 8)
      .map((key) => (nodeIdPattern.test(key) ? "#" + key : say("自定义节点")))
      .join("、") + (ids.length > 8 ? " … " + ids.length + say(" 个节点") : "")
  return [
    say("修改 #{0} 可能影响 {1} 个下游节点。", id, downstream.length),
    say("直接相连") + "　" + labels(direct),
    ends.length ? say("分支末端") + "　" + labels(ends) : say("没有找到分支末端，请检查循环连线。"),
  ].join("\n\n")
}

function parse(text: string, values: Turn["options"]) {
  const raw = { ...values }
  const size = text.match(/(\d{2,5})\s*[xX×*]\s*(\d{2,5})/)
  if (size) {
    raw.width = +size[1]
    raw.height = +size[2]
  }
  const steps =
    text.match(/(?:步数|steps?|ステップ数?|스텝|단계|pasos?)[^\d,，、]{0,5}(\d+)/i)?.[1] ??
    text.match(/(\d+)\s*(?:步|steps?\b|ステップ|스텝|단계|pasos?\b)/i)?.[1]
  const seed = text.match(/(?:种子|seed|シード|시드|semilla)[^\d,，、]{0,5}(\d+)/i)
  const cfg = text.match(/cfg\D{0,5}(\d+(?:\.\d+)?)/i)
  if (steps) raw.steps = Number(steps)
  if (seed) raw.seed = +seed[1]
  if (cfg) raw.cfg = +cfg[1]
  const model = text.match(/(?:模型|checkpoint)[\s:：改为成换用]+([^\s，,]+\.(?:safetensors|ckpt))/i)
  if (model) raw.checkpoint = model[1]
  const neg = text.match(
    /^(?:负[向面]提示词|negative prompt|ネガティブプロンプト|네거티브 프롬프트|prompt negativo)[\s:：改为成换用]+(.+)/i,
  )
  if (neg) raw.negative = neg[1]
  const result = options.safeParse(raw)
  if (!result.success)
    throw new Problem(400, "请检查尺寸（64–4096 且为 8 的倍数）、步数（1–150）、CFG（0–30）和种子")
  return { settings: !!(size || steps || seed || cfg || model || neg), options: result.data }
}

export async function local(
  g: Graph,
  { text, options: values, language, selected }: Turn,
  renderEngine: RenderEngine,
  tool: (name: string) => void,
  lastError?: string,
) {
  const say = translator(language)
  const issues = (list: string[]) => list.map((v) => issueText(v, language))
  const exists = Object.keys(g).length > 0
  if (/^\/fork\b/.test(text)) {
    if (values.mode === "inspect") return { text: say("只读诊断模式下无法修改工作流。") }
    const [, output, ...effects] = text.trim().split(/\s+/)
    tool("效果对照")
    const plan = planVariants(g, await renderEngine.catalog(true), output, effects)
    if (!plan) return { text: say("无法创建对照，请检查图像连线与可用效果。") }
    tool("校验工作流")
    return {
      graph: plan.draft,
      targets: plan.slots.map((s) => s.output),
      text:
        say("保留输出 #{0}，新增以下分支。确认后运行。", output) +
        "\n\n" +
        plan.slots.map((s) => "- " + s.effect + " #" + s.node + " → #" + s.output).join("\n"),
    }
  }
  if (/^\/insert\b/.test(text)) {
    if (values.mode === "inspect") return { text: say("只读诊断模式下无法修改工作流。") }
    const match = /^\/insert\s+#?(\d+(?::\d+)*)\s+(\w+)\s+([\w.:-]+)$/.exec(text)
    if (!match) return { text: say("用法 /insert 2 images ImageInvert") }
    const [, node, field, name] = match
    tool("检查输入连线")
    const plan = insertTransform(g, await renderEngine.catalog(), node, field, name)
    if (!plan) return { text: say("无法插入，请检查原连线、端口类型和必填参数。") }
    tool("插入处理节点")
    return {
      graph: plan.draft,
      text: say("已在 #{0} 和 #{1} 的 {2} 之间插入 {3} #{4}。", plan.source, node, field, name, plan.id),
    }
  }
  const origin = impactNode(text)
  if (origin !== undefined) {
    tool("追踪下游节点")
    return { text: impactReply(g, origin, say) }
  }
  const edit = outputRequest(text)
  if (edit) {
    tool(edit.variation ? "另做一版" : "单独编辑输出")
    if (values.mode === "inspect") return { text: say("只读诊断模式下无法修改工作流。") }
    tool("校验工作流")
    const plan = await renderEngine.reviewOutput(g, edit)
    if (!plan.graph) return { text: say(plan.error) }
    return {
      graph: plan.graph,
      targets: [plan.output],
      text:
        (edit.variation
          ? say("保留输出 #{0}，新版本已添加到输出 #{1}。", edit.output, plan.output)
          : say(
              edit.also
                ? "已将输出 #{0} 的改动保存为一个版本，其他分支保持不变。"
                : edit.side === "sampling"
                  ? "仅调整了输出 #{0} 的采样参数。"
                  : "只更新了输出 #{0} 的提示词，其他分支保持不变。",
              edit.output,
            )) +
        " " +
        (plan.issues.length
          ? say("运行前仍有 {0} 项问题需要检查。", plan.issues.length)
          : say("确认运行后才会出图。")),
    }
  }
  if (/^\/(?:compose|variation)\b/i.test(text)) throw new Problem(400, "工具参数无效，原工作流已保留。")
  const sampling = samplingRequest(text, g, selected)
  if (sampling || samplingIntent(text)) {
    if (values.mode === "inspect") return { text: say("只读诊断模式下无法修改工作流。") }
    tool("核对采样分支")
    if (!sampling)
      return { text: say("请指定采样器和参数，例如 /compare 5 steps=40 或 /tune 5 cfg=6。") }
    if (!sampling.id) return { text: say("请先选择一个 K 采样器，再调整步数、CFG 或种子。") }
    const plan = planSampling(g, sampling, language)
    if (!plan.graph) return { text: say(plan.error) }
    tool("校验工作流")
    const after = await renderEngine.reviewChange(g, plan.graph)
    if (!after.accepted) return { text: say("改动未保存。请检查节点定义和采样参数，或先修复工作流。") }
    const field = sampling.series?.field
    const note = field
      ? say("已保存 {0} 组对照，原采样器 #{1} 保持不变。", plan.rows.length, sampling.id) +
        "\n\n" +
        plan.rows
          .map(
            (r) =>
              "- " +
              (field === "cfg" ? "CFG" : say(field === "steps" ? "步数" : "种子")) +
              " " +
              r.value +
              " → #" +
              r.output +
              (r.reused ? " (" + say("原分支") + ")" : ""),
          )
          .join("\n") +
        "\n\n"
      : sampling.compare
        ? say(
            "已保留 #{0}，新增采样器 #{1}，对照图由 #{2} 输出。",
            sampling.id,
            plan.added[0],
            plan.added[2],
          )
        : say("已更新采样器 #{0}，涉及 {1} 个下游节点。", sampling.id, plan.impact.downstream.length)
    return {
      graph: plan.graph,
      targets: field ? plan.rows.map((r) => r.output) : undefined,
      text:
        note +
        (after.issues.length
          ? " " + say("运行前仍有 {0} 项问题需要检查。", after.issues.length)
          : " " + say("确认运行后才会出图。")),
    }
  }
  if (/^\/(choices|pick)\b/.test(text)) {
    tool("本机节点选项")
    const [, op, id, field, index] = /^\/(choices|pick)\s+(\S+)\s+(\S+)(?:\s+(\d+))?$/.exec(text) ?? []
    if (!id || !Object.hasOwn(g, id))
      return { text: say("请指定节点和输入名，例如 /choices 1 ckpt_name。") }
    const choices = await renderEngine.choices(g[id].class_type, field)
    if (op === "choices") {
      const start = Math.max(0, Number(index || 1) - 1)
      return {
        text:
          choices
            .slice(start, start + 40)
            .map((v, i) => start + i + 1 + ". " + v)
            .join("\n") || say("没有可用选项。"),
      }
    }
    if (values.mode === "inspect" || isLink(g[id].inputs[field]))
      return { text: say("请退出只读诊断并确认参数未连接。") }
    const value = choices[Number(index) - 1]
    if (value === undefined) return { text: say("请先用 /choices 查看可用的选项序号。") }
    const graph = command(g, "/set " + id + " " + field + " " + JSON.stringify(value))
    const d = await renderEngine.diagnose(graph)
    return { graph, text: [say("已更新节点选项。"), ...issues(d.issues)].join("\n\n") }
  }
  if (/^\/(set|connect|remove|add|disconnect|copy|batch)\b/.test(text)) {
    if (values.mode === "inspect") return { text: say("只读诊断模式下无法修改工作流。") }
    tool("编辑节点")
    if (text.startsWith("/batch")) {
      let commands: unknown
      try {
        commands = JSON.parse(text.slice(6))
      } catch {
        throw new Problem(400, "请使用 JSON 指令数组")
      }
      const graph = batch(g, commands)
      if (!(await renderEngine.reviewChange(g, graph)).accepted)
        throw new Problem(422, "批量修改产生新的校验问题，本次修改未保存。")
      return { graph, text: say("已在一个版本中保存所有节点改动。") }
    }
    const graph = command(g, text)
    const d = await renderEngine.diagnose(graph)
    return {
      graph,
      repair: d.brokenLinks,
      text: [say("已更新画布。"), ...issues(d.issues)].join("\n\n"),
    }
  }
  if (/^\/nodes\b/.test(text)) {
    tool("搜索节点")
    const q = text.slice(6).trim().toLowerCase()
    return {
      text:
        Object.keys(await renderEngine.catalog())
          .filter((t) => t.toLowerCase().includes(q))
          .slice(0, 80)
          .join(" · ") || say("没有匹配节点"),
    }
  }
  if (text === "/queue") {
    tool("查询队列")
    const q = await renderEngine.queue()
    return { text: say("运行中 {0} · 等待中 {1}", q.queue_running.length, q.queue_pending.length) }
  }
  if (text === "/status") {
    tool("检查内置引擎")
    const s = await renderEngine.status()
    return {
      text: say(engineLabels[s.phase]),
    }
  }
  const { options: o, settings } = parse(text, values)
  if (text === "/demo" && o.mode === "agent") {
    tool("创建连通性测试")
    const graph: Graph = {
      "1": {
        class_type: "EmptyImage",
        inputs: { width: 256, height: 256, batch_size: 1, color: 6940610 },
      },
      "2": {
        class_type: "SaveImage",
        inputs: { images: ["1", 0], filename_prefix: "ComfyUI-Agent-test" },
      },
    }
    return {
      graph,
      text: say("已创建 256 × 256 纯色工作流。点击「运行工作流」即可出图，无需下载模型。"),
    }
  }
  if (/^(?:\/models|列出模型|有哪些模型|查看模型|模型列表)/i.test(text)) {
    tool("查询模型")
    const models = await renderEngine.models()
    return {
      text: models.length
        ? say("可用 Checkpoint") + "\n\n" + models.map((m) => "- " + m).join("\n")
        : say("当前没有可用的 Checkpoint。"),
    }
  }
  if (
    o.mode === "inspect" ||
    /^(?:\/check|检查|诊断|排错|调试|分析|解释|为什么|报错|(?:check workflow|ワークフローを確認|워크플로 확인|revisar flujo)$)/i.test(
      text,
    )
  ) {
    tool("检查节点与连接")
    const d = await renderEngine.diagnose(g)
    const nodes = Object.values(g).map((n) => n._meta?.title || n.class_type)
    return {
      repair: d.brokenLinks,
      text: [
        exists
          ? say("当前工作流包含 {0} 个节点。", nodes.length) + "\n\n" + nodes.join(" → ")
          : say("请先导入 API 格式 JSON，或输入画面描述。"),
        d.online ? say("已按当前引擎的节点定义检查工作流。") : say("引擎尚未就绪，当前只检查图结构。"),
        d.issues.length
          ? issues(d.issues)
              .map((v) => "- " + v)
              .join("\n")
          : say("未发现结构问题。"),
        lastError ? say("上次执行失败") + "\n\n" + lastError : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
    }
  }
  if (/^(运行|执行|开始生成|\/run)\s*[！!。]?$/.test(text))
    return {
      text: say(
        exists ? "请检查画布并点击「运行工作流」提交当前版本。" : "请先输入画面描述或导入工作流。",
      ),
    }
  if (
    /^(帮助|你好|hi|hello|help|ヘルプ|こんにちは|도움말|안녕하세요|ayuda|hola|\/help)[！!。]?$/i.test(
      text,
    )
  )
    return {
      text: say(
        "本地模式支持文生图、图生图和参数编辑。输入画面描述创建工作流，之后可以说「改成 768×1024，30 步」或「检查工作流」。输入 /impact 5 查看节点 5 的影响范围。输入「对照 40 步」可保留原采样器，另建分支。",
      ),
    }
  if (text.startsWith("/") && !/^\/new\b/.test(text))
    return { text: say("未识别这条指令。输入 /commands 查看可用操作。") }
  let graph: Graph
  const fresh = !exists || o.image || /^(新建|重建|重新创建|\/new)/.test(text)
  if (fresh) {
    tool(o.image ? "搭建图生图工作流" : "搭建文生图工作流")
    o.checkpoint ||= await renderEngine.choose()
    graph = build(text.replace(/^(新建|重建|重新创建|\/new)\s*/, "") || text, o, language)
  } else {
    if (samplerIds(g).length > 1)
      return {
        text: say(
          "工作流有多个采样分支，请用 @ 选择要编辑的采样器。调整共享的提示词或画幅时，请直接选择对应节点。",
        ),
      }
    tool("编辑现有节点")
    graph = structuredClone(g)
    const sampler = Object.values(graph).find((n) => n.class_type === "KSampler")
    const size = Object.values(graph).find((n) =>
      ["EmptyLatentImage", "ImageScale"].includes(n.class_type),
    )
    const loader = Object.values(graph).find((n) => n.class_type === "CheckpointLoaderSimple")
    const encoded = (kind: string) => {
      const link = sampler?.inputs[kind]
      return isLink(link) && graph[link[0]]?.class_type === "CLIPTextEncode"
        ? graph[link[0]].inputs
        : null
    }
    function change(node: Graph[string]["inputs"] | null | undefined, field: string, value: unknown) {
      if (value === undefined) return
      if (!node || isLink(node[field]))
        throw new Problem(422, say("不能直接修改 {0}，请使用画布或配置大模型处理自定义节点", field))
      node[field] = value
    }
    for (const name of ["steps", "cfg", "seed"] as const) change(sampler?.inputs, name, o[name])
    change(size?.inputs, "width", o.width)
    change(size?.inputs, "height", o.height)
    change(loader?.inputs, "ckpt_name", o.checkpoint)
    change(encoded("negative"), "text", o.negative)
    const prompt =
      text.match(/^(?:正向)?提示词[\s:：改为成换用]+(.+)/)?.[1] ??
      text.match(/^(?:(?:positive )?prompt|プロンプト|프롬프트|prompt positivo)\s*[:：]\s*(.+)/i)?.[1]
    if (
      prompt ||
      (!settings &&
        !/(?:步数|steps?|\d+\s*步|\d\s*[xX×*]\s*\d|种子|seed|cfg|\.safetensors|\.ckpt|负[向面]提示词|应用参数|apply settings)/i.test(
          text,
        ))
    ) {
      const previous = encoded("positive")?.text
      change(
        encoded("positive"),
        "text",
        prompt || (/^(加上|增加|添加|再加)/.test(text) ? previous + ", " + text : text),
      )
    }
  }
  tool("校验工作流")
  const check = await renderEngine.diagnose(graph)
  const latent = Object.values(graph).find((n) =>
    ["EmptyLatentImage", "ImageScale"].includes(n.class_type),
  )?.inputs
  const sample = Object.values(graph).find((n) => n.class_type === "KSampler")?.inputs
  const summary = [
    latent && latent.width + " × " + latent.height,
    sample && sample.steps + say(" 步"),
    sample && "CFG " + sample.cfg,
  ]
    .filter(Boolean)
    .join(" · ")
  const notes = check.issues.length
    ? issues(check.issues)
        .map((i) => "- " + i)
        .join("\n")
    : say("未发现结构问题。")
  return {
    graph,
    text: [
      fresh ? say(o.image ? "已搭建图生图工作流。" : "已搭建文生图工作流。") : say("已更新工作流。"),
      summary,
      notes,
      check.online
        ? say("确认参数后可点击「运行工作流」。")
        : say("草稿已保存在本地。引擎就绪后可在画布中选择模型并运行。"),
    ]
      .filter(Boolean)
      .join("\n\n"),
  }
}
