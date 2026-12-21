import { fileURLToPath } from "node:url"
import { readFileSync } from "node:fs"
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
export default defineConfig({
  envDir: false,
  build: {
    license: { fileName: "dependencies.txt" },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/\/(?:web\/src\/messages|shared\/(?:language|feedback))\.ts$/.test(id)) return "index-i18n"
        },
      },
    },
  },
  plugins: [
    react(),
    {
      name: "studio-notices",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "notices.txt", source: notices() })
      },
      configureServer(server) {
        server.middlewares.use("/notices.txt", (_, res) => {
          res.setHeader("Content-Type", "text/plain; charset=utf-8")
          res.end(notices())
        })
      },
    },
  ],
  server: {
    fs: {
      allow: ["./", "../shared/", "../node_modules/"].map((path) =>
        fileURLToPath(new URL(path, import.meta.url)),
      ),
    },
    host: "127.0.0.1",
    port: 6100,
    strictPort: true,
    proxy: { "/api/": { target: "http://127.0.0.1:7100", changeOrigin: false } },
  },
})

function notices() {
  return ["LICENSE", "comfyui/core/NOTICE.md", "licenses/components.txt", "licenses/apache-2.0.txt"]
    .map((name) => readFileSync(new URL("../" + name, import.meta.url), "utf8"))
    .join("\n\n")
}
