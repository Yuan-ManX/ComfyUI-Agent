import type { FastifyInstance } from "fastify"
import type { Services } from "../server.ts"
import { Problem } from "../errors.ts"
import { Resources } from "../services/resources.ts"

export function resources(app: FastifyInstance, { cfg, comfy, store }: Services) {
  if (!cfg.localWorkspace) return
  const library = new Resources()
  async function idle() {
    if (store.pending().length) throw new Problem(409, "请等待工作台任务完成")
    if (comfy.runtime.phase === "ready") {
      const queue = await comfy.queue()
      if (queue.queue_pending.length || queue.queue_running.length)
        throw new Problem(409, "请等待原生画布任务完成")
    } else if (comfy.runtime.phase !== "failed") throw new Problem(409, "请等待引擎启动")
  }
  app.get("/api/resources", () => library.list())
  app.post("/api/resources/move", async (r) => {
    await idle()
    const result = await library.move(r.body)
    comfy.invalidate()
    return result
  })
  app.post("/api/engine/free", async () => {
    await idle()
    return comfy.free()
  })
  app.post("/api/engine/restart", async () => {
    await idle()
    if (!(await comfy.runtime.restart())) throw new Problem(409, "引擎正在重启")
    comfy.invalidate()
    return comfy.status()
  })
}
