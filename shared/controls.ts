// The same allowlist drives the local parser, the command picker and model proposals.
export const controls = {
  run: "运行工作流",
  branch: "分支提示词",
  repair: "修复连线",
  jobs: "查看任务队列",
  cancel: "取消当前任务",
  gallery: "打开作品库",
  versions: "查看版本",
  restore: "恢复版本",
  workflows: "打开工作流库",
  save: "保存画布",
  push: "发送到原生画布",
  focus: "定位节点",
  fit: "适应画布",
  layout: "整理布局",
  undo: "撤销画布修改",
  redo: "重做画布修改",
  native: "原生命令",
  canvas: "切换原生画布",
  light: "切换工作流画布",
  library: "管理模型",
  plugins: "管理插件",
  install: "安装模型或插件",
  catalog: "查看节点库",
  restart: "重启引擎",
  free: "释放显存",
  settings: "工作台设置",
  import: "导入工作流",
  export: "导出工作流",
  upload: "上传图片",
  commands: "全部指令",
} as const
export type Control = keyof typeof controls
export type Action = { name: Control; arg?: string }
export const readControls: Control[] = [
  "repair",
  "jobs",
  "gallery",
  "versions",
  "workflows",
  "focus",
  "fit",
  "settings",
  "commands",
]
export const controlNames = Object.keys(controls) as Control[]
export function action(name: string, arg = ""): Action | undefined {
  if (!Object.hasOwn(controls, name) || typeof arg !== "string") return
  if (name === "branch" && !/^\d+(?::\d+)*$/.test(arg)) return
  if (name === "focus" && !/^\d{1,16}$/.test(arg)) return
  if (name === "restore" && !/^[1-9]\d{0,7}$/.test(arg)) return
  if (name === "run" && arg && arg !== "changed") {
    if (!/^#?\d+(?::\d+)*(?:\s*[,，、]\s*#?\d+(?::\d+)*)*$/.test(arg)) return
    arg = [...new Set(arg.replace(/[#\s]/g, "").split(/[,，、]/))].join(",")
  }
  if (
    arg &&
    ![
      "run",
      "branch",
      "restore",
      "focus",
      "native",
      "library",
      "plugins",
      "catalog",
      "install",
    ].includes(name)
  )
    return
  if (arg.length > 100 || /[\x00-\x1f/\\]/.test(arg)) return
  return { name: name as Control, ...(arg ? { arg } : {}) }
}

const shortcuts: [Control, RegExp][] = [
  [
    "repair",
    /^(?:(?:自动)?(?:修复|修好|恢复)(?:工作流)?(?:的)?(?:断线|连接|连线|断开的连线|断开的连接)|修复工作流|(?:fix|repair) (?:broken )?(?:links|connections|workflow)|接続を修復|연결 복구|reparar conexiones)$/i,
  ],
  [
    "run",
    /^(?:只|仅)?(?:跑|运行|执行|渲染)(?:输出|分支|节点)?\s*(#?\d+(?::\d+)*(?:\s*[,，、]\s*#?\d+(?::\d+)*)*)$/,
  ],
  ["run", /^(?:运行|执行|开始生成|开始出图|提交任务|运行当前工作流|run)$/i],
  ["jobs", /^(?:任务队列|打开任务队列|查看队列)$/],
  ["cancel", /^(?:停止生成|中断生成|取消任务|停止当前任务)$/],
  ["gallery", /^(?:作品库|查看作品|查看结果|打开画廊)$/],
  ["save", /^(?:保存工作流|读取到\s*Agent|同步到\s*Agent|保存版本)$/i],
  ["focus", /^(?:定位|选中|找到)(?:节点)?\s*#?(\d+)$/],
  ["restore", /^(?:恢复到?|切换到?|回到)(?:版本)?\s*v?\s*(\d+)$/i],
  ["versions", /^(?:版本记录|历史版本|查看历史版本)$/],
  ["fit", /^(?:缩放到适合|全览画布|显示全部节点)$/],
  ["layout", /^(?:自动布局|整理画布|整理节点)$/],
  ["undo", /^撤销$/],
  ["redo", /^重做$/],
  ["native", /^(?:原生命令|搜索命令|查找命令)\s*(.*)$/],
  ["plugins", /^(?:停用|启用|管理|查找)(?:插件|自定义节点)\s*(.*)$/],
  ["library", /^(?:停用|启用|管理|查找)模型\s*(.*)$/],
  ["plugins", /^(?:插件管理|查看插件|管理自定义节点)$/],
  ["library", /^(?:模型管理|打开模型库)$/],
  ["install", /^安装(?:模型|插件|自定义节点)\s*(.*)$/],
  ["catalog", /^(?:查找节点|搜索节点)\s*(.*)$/],
  ["free", /^(?:卸载模型并释放显存|清理显存)$/],
]
export function parseControl(text: string): Action | undefined {
  if (text.trim() === "/") return { name: "commands" }
  const value = text
    .trim()
    .replace(/^(?:请帮我|帮我|请)\s*/, "")
    .replace(/[。！!]$/, "")
  if (
    /^(?:(?:只|仅)(?:跑|运行|执行|渲染|生成)(?:本次)?(?:改动|修改|变化|变更|受影响)(?:过)?的?(?:分支|输出)|run changed)$/i.test(
      value,
    )
  )
    return action("run", "changed")
  if (/^run (?:output[s]? )?#?\d/i.test(value))
    return action("run", value.replace(/^run (?:outputs? )?/i, ""))
  if (
    /^(?:変更した分岐のみ実行|변경된 분기만 실행|ejecutar ramas modificadas|run changed branches)$/i.test(
      value,
    )
  )
    return action("run", "changed")
  if (/^(?:実行|워크플로 실행|ejecutar flujo|run workflow)$/i.test(value)) return action("run")
  const slash = /^\/(\w+)(?:\s+(.+))?$/.exec(value)
  if (slash) return action(slash[1], slash[2]?.trim())
  const exact = controlNames.find((key) => controls[key] === value)
  if (exact) return action(exact)
  for (const [key, pattern] of shortcuts) {
    const match = pattern.exec(value)
    if (match) return action(key, match[1]?.trim())
  }
}

export type CanvasCommand = {
  name: "focus" | "fit" | "layout" | "save" | "push" | "undo" | "redo" | "native" | "execute"
  arg?: string
}
export type NativeEntry = { id: string; label: string }
export type CanvasHandle = { control: (command: CanvasCommand) => void }

// Match complete node instructions only, so ordinary prompts stay intact.
export function nodeInstruction(text: string, selected?: string) {
  const value = text
    .trim()
    .replace(/^(?:请帮我|帮我|请)\s*/, "")
    .replace(/[。！!]$/, "")
  const focused =
    /^在(?:当前|选中)(?:的)?节点\s*的?\s*([a-zA-Z_]\w*)\s*(?:前|之前|上)插入\s*([A-Za-z_][\w.:-]*)$/.exec(
      value,
    )
  if (focused) return selected ? "/insert " + selected + " " + focused[1] + " " + focused[2] : "/insert"
  const english =
    /^insert\s+([A-Za-z_][\w.:-]*)\s+before\s+(?:#?(\d+(?::\d+)*)|selected)\.([a-zA-Z_]\w*)$/i.exec(
      value,
    )
  if (english) {
    const id = english[2] || selected
    return id ? "/insert " + id + " " + english[3] + " " + english[1] : "/insert"
  }
  const insert =
    /^在节点\s*#?(\d+(?::\d+)*)\s*的?\s*([a-zA-Z_]\w*)\s*(?:前|之前|上)插入\s*([A-Za-z_][\w.:-]*)$/.exec(
      value,
    )
  if (insert) return "/insert " + insert.slice(1).join(" ")
  const copy = /^复制节点\s*#?(\d+)\s*(?:到|为|成)\s*(?:节点)?\s*#?(\d+)$/.exec(value)
  if (copy) return "/copy " + copy[1] + " " + copy[2]
  const remove = /^(?:删除|移除)节点\s*#?(\d+)$/.exec(value)
  if (remove) return "/remove " + remove[1]
  const disconnect = /^断开节点\s*#?(\d+)\s*(?:的)?\s*([a-zA-Z_]\w*)$/.exec(value)
  if (disconnect) return "/disconnect " + disconnect[1] + " " + disconnect[2]
  const connect =
    /^(?:把|将)?节点\s*#?(\d+)\s*(?:的)?输出\s*(\d+)\s*(?:连接|接)到节点\s*#?(\d+)\s*(?:的)?\s*([a-zA-Z_]\w*)$/.exec(
      value,
    )
  if (connect) return "/connect " + connect.slice(1).join(" ")
  const add = /^(?:新增|添加)节点\s*#?(\d+)\s+([A-Za-z_][\w.:-]*)(?:\s+(\{.*\}))?$/.exec(value)
  if (add) return "/add " + add[1] + " " + add[2] + " " + (add[3] || "{}")
  const set =
    /^(?:将|把|设置|修改)?节点\s*#?(\d+)\s*(?:的)?\s*([a-zA-Z_]\w*)\s*(?:设置为|改为|设为|改成|为|=)\s*(.+)$/.exec(
      value,
    )
  if (set) {
    let literal = set[3]
    if (!/^(?:true|false|null|-?\d+(?:\.\d+)?)$/.test(literal) && !literal.startsWith('"'))
      literal = JSON.stringify(literal)
    return "/set " + set[1] + " " + set[2] + " " + literal
  }
}
export function removesNode(text: string) {
  if (/^\/remove\b/.test(text)) return true
  if (!text.startsWith("/batch ")) return false
  try {
    const items: unknown = JSON.parse(text.slice(6))
    return (
      Array.isArray(items) && items.some((line) => typeof line === "string" && /^\/remove\b/.test(line))
    )
  } catch {
    return false
  }
}
