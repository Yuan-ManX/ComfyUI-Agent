import { createServer, request } from "node:http"
import { readFile } from "node:fs/promises"
import { extname } from "node:path"
const frameSources = "http://localhost:7100 http://127.0.0.1:7100"
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
}
const server = createServer(async (req, res) => {
  const path = req.url.split("?")[0]
  if (path.startsWith("/api/")) {
    const proxy = request(
      { host: "127.0.0.1", port: 7100, path: req.url, method: req.method, headers: req.headers },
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
        "cache-control": path === "/" || path === "/index.html" ? "no-store" : "no-cache",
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
server.listen(6100, process.env.WEB_HOST || "127.0.0.1", () =>
  console.log("ComfyUI-Agent · http://localhost:6100"),
)
