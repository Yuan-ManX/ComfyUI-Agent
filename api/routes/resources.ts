import type { FastifyInstance } from "fastify"
import type { Services } from "../server.ts"
import { Problem } from "../errors.ts"
import { Resources } from "../services/resources.ts"

export function resources(app: FastifyInstance, { cfg, renderEngine, store }: Services) {
  if (!cfg.localWorkspace) return
  const library = new Resources()
  async function idle() {
    if (store.pending().length) throw new Problem(409, "请等待工作台任务完成")
    if (renderEngine.runtime.phase === "ready") {
      const queue = await renderEngine.queue()
      if (queue.queue_pending.length || queue.queue_running.length)
        throw new Problem(409, "请等待创作画布任务完成")
    } else if (renderEngine.runtime.phase !== "failed") throw new Problem(409, "请等待引擎启动")
  }
  app.get("/api/resources", () => library.list())
  app.post("/api/resources/move", async (r) => {
    await idle()
    const result = await library.move(r.body)
    renderEngine.invalidate()
    return result
  })
  app.post("/api/engine/free", async () => {
    await idle()
    return renderEngine.free()
  })
  app.post("/api/engine/restart", async () => {
    await idle()
    if (!(await renderEngine.runtime.restart())) throw new Problem(409, "引擎正在重启")
    renderEngine.invalidate()
    return renderEngine.status()
  })
}
