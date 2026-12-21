import { createServer } from "node:http"
import { readFile } from "node:fs/promises"
import { extname } from "node:path"

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
}
const base = new URL("./public/", import.meta.url)
const server = createServer(async (req, res) => {
  const url = req.url.split("?")[0]
  const path = url === "/" ? "/index.html" : url
  const type = types[extname(path)]
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end()
    return
  }
  if (type && /^\/(?:[a-z]+\/)*[a-z0-9-]+\.[a-z]+$/i.test(path)) {
    try {
      const data = await readFile(new URL(path.slice(1), base))
      res.writeHead(200, {
        "Content-Type": type,
        "Content-Length": data.length,
        "Cache-Control": path.startsWith("/assets/") ? "public, max-age=86400" : "no-cache",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'",
      })
      res.end(req.method === "HEAD" ? undefined : data)
      return
    } catch (error) {
      if (error.code !== "ENOENT") console.error("Website asset unavailable")
    }
  }
  res.writeHead(404).end("404")
})
server.on("error", () => {
  console.error("Website failed to start")
  process.exitCode = 1
})
server.listen(5000, "127.0.0.1", () => console.log("ComfyUI-Agent Website  http://localhost:5000"))
for (const event of ["SIGINT", "SIGTERM"]) process.once(event, () => server.close())
