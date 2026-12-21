import { tr } from "./i18n.ts"
import { useState } from "react"
import { ChevronRight, Search } from "lucide-react"
import { controls, controlNames, type NativeEntry } from "../../shared/controls"

const examples = [
  ["检查工作流", "/check"],
  ["引擎状态", "/status"],
  ["查询队列数量", "/queue"],
  ["查看模型", "/models"],
  ["搜索节点", "/nodes Image"],
  ["查看输出分支", "/outputs"],
  ["只运行指定输出", "/run 7"],
  ["只运行有改动的分支", "/run changed"],
  ["查看影响范围", "/impact 5"],
  ["查看输入选项", "/choices 1 ckpt_name"],
  ["选择第一个选项", "/pick 1 ckpt_name 1"],
  ["修改参数", "/set 5 steps 40"],
  ["采样对照", "/compare 5 steps=40"],
  ["多组对照", "/compare 5 steps=20,30,40"],
  ["修改采样器", "/tune 5 cfg=6"],
  ["新增节点", '/add 8 PreviewImage {"images":["6",0]}'],
  ["复制节点", "/copy 5 8"],
  ["插入处理节点", "/insert 7 images ImageInvert"],
  ["连接节点", "/connect 6 0 7 images"],
  ["断开连线", "/disconnect 7 images"],
  ["移除节点", "/remove 8"],
  ["批量修改", '/batch ["/set 5 steps 30","/set 5 cfg 6"]'],
  ["纯色出图测试", "/demo"],
  ["新建工作流", "/new 山间列车"],
]
const commands = [
  ...controlNames
    .filter((key) => key !== "commands")
    .map((key) => ({
      text:
        "/" + key + (key === "branch" ? " 7" : key === "focus" ? " 5" : key === "restore" ? " 1" : ""),
      title: controls[key],
      example: key === "branch" || key === "focus" || key === "restore",
    })),
  ...examples.map(([title, text]) => ({ title, text, example: true })),
]

export const commandRows = () =>
  commands.map((row) => ({ ...row, title: tr(row.title), text: tr(row.text) }))

export function Commands({
  native,
  query = "",
  choose,
}: {
  native?: NativeEntry[]
  query?: string
  choose: (text: string, example: boolean) => void
}) {
  const [filter, search] = useState(query)
  const rows = native
    ? native.map(({ id, label }) => ({ title: label || id, text: id, example: false }))
    : commandRows()
  const matches = rows.filter(({ title, text }) =>
    (title + " " + text).toLowerCase().includes(filter.trim().toLowerCase()),
  )
  return (
    <section className="command-panel">
      <label>
        <Search size={16} />
        <input
          autoFocus
          placeholder={native ? tr("搜索原生命令") : tr("搜索操作或输入 / 指令")}
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <small>
        {matches.length} {tr("项")} ·{" "}
        {native ? tr("仅执行你信任的命令，执行前请确认") : tr("带参数的示例会填入输入框，发送前可修改")}
      </small>
      <div>
        {matches.map(({ text, title, example }) => (
          <button key={text} onClick={() => choose(text, example)} title={text}>
            <span className="cut">{title}</span>
            <code className="cut">{text !== title ? text : ""}</code>
            <ChevronRight size={14} />
          </button>
        ))}
        {!matches.length && <p>{tr("没有匹配的命令")}</p>}
      </div>
    </section>
  )
}
