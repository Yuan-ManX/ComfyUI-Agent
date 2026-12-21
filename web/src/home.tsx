import { tr } from "./i18n.ts"
import { useState } from "react"
import { ArrowUpRight, Heart, RefreshCw, ChevronUp, ChevronDown } from "lucide-react"
import { ideas, type Idea } from "./ideas"

const filters = ["推荐", ...new Set(ideas.map((item) => item.category)), "收藏"]
const key = "comfyui-agent:favorite-scenes"
function saved() {
  try {
    const ids = JSON.parse(localStorage.getItem(key) || "[]")
    return new Set<string>(Array.isArray(ids) ? ids : [])
  } catch {
    return new Set<string>()
  }
}
export function Inspiration({ choose }: { choose: (idea: Idea) => void }) {
  const [favorites, save] = useState(saved)
  const [filter, filterBy] = useState("推荐")
  const [group, set] = useState(0)
  const [all, expand] = useState(false)
  const visible =
    filter === "推荐"
      ? all
        ? ideas
        : ideas.slice(group * 6, group * 6 + 6)
      : ideas.filter((item) => (filter === "收藏" ? favorites.has(item.id) : item.category === filter))
  function favorite(id: string) {
    const next = new Set(favorites)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    save(next)
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
    } catch {
      /* Storage may be disabled. */
    }
  }
  return (
    <section className="inspiration">
      <div className="section-title">
        <div className="filters">
          {filters.map((name) => (
            <button key={tr(name)} aria-pressed={name === filter} onClick={() => filterBy(name)}>
              {name === "收藏" && <Heart size={14} />}
              {tr(name)}
            </button>
          ))}
        </div>
        <div className="spacer" />
        {filter === "推荐" && (
          <>
            {!all && (
              <button onClick={() => set(1 - group)}>
                <RefreshCw size={14} />
                {tr("换一组")}
              </button>
            )}
            <button aria-expanded={all} onClick={() => expand(!all)}>
              {all ? tr("收起") : tr("查看全部")}
              {all ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            </button>
          </>
        )}
      </div>
      {!visible.length && <p className="empty-likes">{tr("暂无收藏")}</p>}
      <div className="cards" key={filter + group + all}>
        {visible.map((idea) => {
          const { id, name, prompt, tile, focus } = idea
          const asset = tile === undefined ? id : tile > 3 ? "gallery2" : "gallery"
          const pos =
            tile === undefined
              ? focus
              : (tile % 2 ? "99.5%" : "0.5%") + " " + (tile % 4 >= 2 ? "99.5%" : "0.5%")
          return (
            <div className="scene-card" key={id}>
              <button className="idea" onClick={() => choose(idea)} title={tr(prompt)}>
                <div
                  className={tile === undefined ? "cover scene" : "cover"}
                  style={{ backgroundImage: "url(/" + asset + ".webp)", backgroundPosition: pos }}
                />
                <span>
                  {tr(name)}
                  <ArrowUpRight size={16} />
                </span>
              </button>
              <button
                className="like"
                aria-pressed={favorites.has(id)}
                aria-label={tr("收藏") + " " + tr(name)}
                onClick={() => favorite(id)}
              >
                <Heart size={16} fill={favorites.has(id) ? "currentColor" : "none"} />
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}
