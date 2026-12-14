import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
if (existsSync(".env")) process.loadEnvFile(".env")
const children = []
function start(args, env = process.env) {
  const child = spawn(process.execPath, args, { stdio: "inherit", env })
  children.push(child)
  child.on("exit", (code) => stop(code ?? 1))
}
let stopping = false
function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill("SIGTERM")
}
const dev = process.argv.includes("--dev")
start(["--import", "tsx", ...(dev ? ["--watch"] : []), "api/main.ts"])
if (dev) start(["node_modules/vite/bin/vite.js", "web"])
else start(["web/server.mjs"])
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => stop(0))
