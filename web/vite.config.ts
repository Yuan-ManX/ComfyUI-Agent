import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
export default defineConfig({
  envDir: false,
  plugins: [react()],
  server: {
    fs: {
      allow: ["./", "../shared/", "../agent/workflow.ts", "../node_modules/"].map((path) =>
        fileURLToPath(new URL(path, import.meta.url)),
      ),
    },
    host: "127.0.0.1",
    port: 4000,
    strictPort: true,
    proxy: { "/api/": { target: "http://127.0.0.1:7000", changeOrigin: false } },
  },
})
