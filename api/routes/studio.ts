import type { FastifyInstance } from "fastify"
import { Readable } from "node:stream"
import { z } from "zod"
import type { Services } from "../server.ts"
import { graph, jobId } from "../schema.ts"
import { Problem } from "../errors.ts"

export function studio(app: FastifyInstance, { store, comfy, jobs }: Services) {
  app.get("/api/status", () => comfy.status())
  app.get("/api/models", () => comfy.models())
  app.get("/api/nodes", async (r) => {
    const { name } = z.object({ name: z.string().max(160).optional() }).parse(r.query)
    const c = await comfy.catalog()
    if (!name) return Object.keys(c).sort()
    if (!Object.hasOwn(c, name)) throw new Problem(404, "节点未加载")
    return c[name]
  })
  app.post("/api/validate", (r) => comfy.diagnose(graph.parse(r.body)))
  app.addContentTypeParser(
    ["image/png", "image/jpeg", "image/webp"],
    { parseAs: "buffer", bodyLimit: 12 * 1024 * 1024 },
    (_, body, done) => done(null, body),
  )
  app.post("/api/images", (r) => {
    if (!Buffer.isBuffer(r.body)) throw new Problem(415, "请上传 PNG、JPEG 或 WebP")
    return comfy.upload(r.body, r.headers["content-type"]!.split(";")[0])
  })
  app.get("/api/jobs", () => store.jobs())
  app.post("/api/jobs/:id/cancel", (r) => jobs.cancel(z.object({ id: jobId }).parse(r.params).id))
  app.get("/api/jobs/:id/files/:index", async (r, reply) => {
    const { id, index } = z
      .object({ id: jobId, index: z.coerce.number().int().nonnegative() })
      .parse(r.params)
    const asset = store.job(id).assets[index]
    if (!asset) throw new Problem(404, "未找到作品")
    const { type, body } = await comfy.view(asset)
    return reply
      .type(type)
      .header("x-content-type-options", "nosniff")
      .send(Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]))
  })
}
