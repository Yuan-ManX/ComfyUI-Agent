import { isDeepStrictEqual } from "node:util"
import type { Store } from "../data/store.ts"
import type { Comfy } from "./comfy.ts"
import { Problem } from "../errors.ts"
import { activeJob } from "../../shared/types.ts"

export class Jobs {
  private polling?: Promise<void>
  constructor(
    private store: Store,
    private comfy: Comfy,
  ) {}
  async run(id: string, revision: number) {
    const chat = this.store.check(id, revision)
    if (!revision) throw new Problem(400, "请先创建工作流")
    if (this.store.pending().some((j) => j.session === id && j.revision === revision))
      throw new Problem(409, "此版本已在队列中")
    return this.store.addJob(await this.comfy.submit(chat.graph), chat)
  }
  async adopt(id: string, session?: string, revision?: number) {
    const graph = await this.comfy.nativeGraph(id)
    const existing = this.store.jobs().find((job) => job.id === id)
    if (existing) return existing
    let chat = session ? this.store.get(session) : this.store.create()
    // Keep concurrent edits intact when a native queue response arrives late.
    if (session && revision !== chat.revision && !isDeepStrictEqual(chat.graph, graph))
      chat = this.store.create()
    if (!isDeepStrictEqual(chat.graph, graph))
      chat = this.store.save(chat.id, chat.revision, graph, "原生画布运行")
    return this.store.addJob(id, chat)
  }
  async cancel(id: string) {
    const job = this.store.job(id)
    if (!activeJob(job)) return job
    const result = await this.comfy.cancel(id)
    if (result.cancelled) this.store.update(id, "cancelled")
    else await this.refresh()
    return this.store.job(id)
  }
  async drain() {
    await this.polling?.catch(() => {})
  }
  refresh() {
    return (this.polling ??= this.poll().finally(() => {
      this.polling = undefined
    }))
  }
  private async poll() {
    const pending = this.store.pending()
    if (!pending.length) return
    const queue = await this.comfy.queue()
    for (const j of pending) {
      if (queue.queue_running.some((item) => item[1] === j.id)) {
        this.store.update(j.id, "running")
        continue
      }
      if (queue.queue_pending.some((item) => item[1] === j.id)) continue
      const result = await this.comfy.history(j.id)
      if (result)
        this.store.update(j.id, result.error ? "error" : "success", result.error, result.assets)
      else if (Date.now() - j.created > 60000)
        this.store.update(j.id, "error", "在 ComfyUI 队列与历史中均未找到该任务")
    }
  }
}
