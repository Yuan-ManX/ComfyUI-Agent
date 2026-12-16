import { createServer, request } from "node:http"
import { readFile } from "node:fs/promises"
import { extname } from "node:path"
const frameOrigin = new URL(
  process.env.COMFY_URL
    ? process.env.COMFY_UI_URL || process.env.COMFY_URL
    : "http://127.0.0.1:" + (process.env.COMFY_INTERNAL_PORT || "8189"),
).origin
const frameSources = process.env.COMFY_URL
  ? frameOrigin
  : [frameOrigin, frameOrigin.replace("127.0.0.1", "localhost")].join(" ")
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
}
const server = createServer(async (req, res) => {
  const path = req.url.split("?")[0]
  if (path.startsWith("/api/")) {
    const proxy = request(
      { host: "127.0.0.1", port: 7000, path: req.url, method: req.method, headers: req.headers },
      (response) => {
        res.writeHead(response.statusCode, response.headers)
        response.on("error", () => res.destroy()).pipe(res)
      },
    )
    res.on("close", () => proxy.destroy())
    proxy.on("error", () => {
      if (!res.headersSent) res.writeHead(502)
      res.end()
    })
    req.pipe(proxy)
    return
  }
  const file = path === "/" ? "/index.html" : path
  if (/^\/(assets\/)?[a-zA-Z0-9_.-]+$/.test(file) && types[extname(file)]) {
    try {
      const data = await readFile(new URL("./dist" + file, import.meta.url))
      res.writeHead(200, {
        "content-type": types[extname(file)],
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy": `default-src 'self'; frame-src ${frameSources}; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'`,
      })
      res.end(data)
      return
    } catch {}
  }
  res.writeHead(404)
  res.end()
})
server.listen(4000, process.env.WEB_HOST || "127.0.0.1", () =>
  console.log("ComfyUI-Agent · http://localhost:4000"),
)
