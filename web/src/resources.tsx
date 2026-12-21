import { tr } from "./i18n.ts"
import { useEffect, useState } from "react"
import { Boxes, FolderInput, HardDrive, RefreshCw, Search } from "lucide-react"
import { modelFolders, type Resource, type Status } from "../../shared/types"
import { api, errorText } from "./api"
import { Empty } from "./ui"

export function Library({
  initial,
  nodes,
  refresh,
  restarted,
  notify,
  blocked,
}: {
  initial?: { tab: string; query: string }
  nodes: string[]
  refresh: () => void
  restarted: (status: Status) => void
  notify: (msg: string) => void
  blocked: boolean
}) {
  const [items, setItems] = useState<Resource[]>([])
  const [tab, select] = useState(initial?.tab ?? "模型")
  const [query, search] = useState(initial?.query ?? "")
  const [category, setCategory] = useState<Record<string, Resource["kind"]>>({})
  const [pending, wait] = useState(false)
  const [restart, requireRestart] = useState(false)
  const load = () =>
    api<Resource[]>("/resources")
      .then(setItems)
      .catch((e) => notify(errorText(e)))
  useEffect(() => {
    void load()
  }, [])
  const matches = (text: string) => text.toLowerCase().includes(query.trim().toLowerCase())
  const shown = items.filter(
    (item) =>
      matches(item.name) &&
      (tab === "待安装"
        ? item.state === "inbox"
        : item.state !== "inbox" &&
          (tab === "插件" ? item.kind === "custom_nodes" : item.kind !== "custom_nodes")),
  )
  async function move(item: Resource) {
    const { name, state } = item
    const code = item.kind === "custom_nodes"
    const kind = state === "inbox" && !code ? (category[name] ?? item.kind) : item.kind
    if (
      code &&
      state !== "installed" &&
      !confirm(
        tr("插件 ") + name + tr(" 会在引擎重启时以当前用户权限运行代码。确认你已检查来源并信任此插件？"),
      )
    )
      return
    wait(true)
    try {
      const result = await api<{ restart: boolean }>("/resources/move", "POST", {
        name,
        state,
        kind,
        confirmCode: code,
      })
      if (result.restart) requireRestart(true)
      await load()
      refresh()
      notify(result.restart ? tr("插件已更新，请重启引擎生效") : tr("模型列表已更新"))
    } catch (e) {
      notify(errorText(e))
    } finally {
      wait(false)
    }
  }
  async function restartEngine() {
    if (!confirm(tr("重启将重新加载原生画布，请确认已保存修改。"))) return
    wait(true)
    try {
      restarted(await api<Status>("/engine/restart", "POST"))
      requireRestart(false)
    } catch (e) {
      notify(errorText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <section className="library">
      <nav>
        {["模型", "插件", "待安装", "节点"].map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            onClick={() => {
              select(name)
              search("")
            }}
          >
            {tr(name)}
          </button>
        ))}
      </nav>
      <div className="row">
        <Search size={16} />
        <input
          placeholder={tr("搜索") + " " + tr(tab)}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button
          className="secondary"
          aria-label={tr("重新扫描资源")}
          onClick={() => {
            void load()
            refresh()
          }}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      {tab === "待安装" && (
        <p>
          {tr("将 .safetensors 模型、单个 .py 节点或含 __init__.py 的插件目录放入")}{" "}
          <code>data/comfyui/inbox/</code>{" "}
          {tr("后重新扫描。安装会移动文件。请先在引擎环境中准备插件依赖。")}
        </p>
      )}
      {tab === "节点" ? (
        <>
          <p>
            {tr("已加载")} {nodes.length} {tr("个节点")}
          </p>
          <div className="node-list">
            {nodes
              .filter(matches)
              .slice(0, 150)
              .map((n) => (
                <div key={n}>{n}</div>
              ))}
          </div>
        </>
      ) : (
        <div className="resource-list">
          {!shown.length && (
            <Empty>
              {query ? (
                tr("没有匹配的资源")
              ) : tab === "待安装" ? (
                tr("目录内没有可安装的资源")
              ) : (
                <>
                  {tr("暂无")} {tr(tab)}{" "}
                  <button className="revision-link" onClick={() => select("待安装")}>
                    <FolderInput size={14} /> {tr("从本地安装")}
                  </button>
                </>
              )}
            </Empty>
          )}
          {shown.map((item) => (
            <div className="resource" key={item.state + "/" + item.kind + "/" + item.name}>
              {item.kind === "custom_nodes" ? <Boxes size={18} /> : <HardDrive size={18} />}
              <div>
                <strong>{item.name}</strong>
                <small>
                  {item.kind} ·{" "}
                  {item.state === "installed"
                    ? tr("已启用")
                    : item.state === "disabled"
                      ? tr("已停用")
                      : tr("待安装")}
                  {item.dependencies ? tr(" · 含 requirements.txt") : ""}
                </small>
              </div>
              {item.state === "inbox" && item.kind !== "custom_nodes" && (
                <select
                  aria-label={tr("模型目录")}
                  value={category[item.name] ?? item.kind}
                  onChange={(e) =>
                    setCategory({ ...category, [item.name]: e.target.value as Resource["kind"] })
                  }
                >
                  {modelFolders.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              )}
              <button className="secondary" disabled={pending || blocked} onClick={() => move(item)}>
                {item.state === "inbox"
                  ? tr("安装")
                  : item.state === "installed"
                    ? tr("停用")
                    : tr("启用")}
              </button>
            </div>
          ))}
        </div>
      )}
      {(tab === "插件" || restart) && (
        <div className="row">
          <small>{blocked ? tr("请先保存画布，等待任务结束") : tr("插件变更在引擎重启后生效")}</small>
          <div className="spacer" />
          <button className="secondary" disabled={pending || blocked} onClick={restartEngine}>
            {tr("重启引擎")}
          </button>
        </div>
      )}
    </section>
  )
}
