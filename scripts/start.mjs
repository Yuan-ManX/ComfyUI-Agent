import { fileURLToPath } from "node:url"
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
const asset = (file) => fileURLToPath(new URL("../" + file, import.meta.url))
start(["--import", import.meta.resolve("tsx"), ...(dev ? ["--watch"] : []), asset("api/main.ts")])
const webEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) =>
    /^(?:PATH|HOME|TEMP|TMP|TMPDIR|LANG|SYSTEMROOT|NODE_ENV|WEB_HOST)$/i.test(key),
  ),
)
if (dev) start(["node_modules/vite/bin/vite.js", "web"], webEnv)
else start([asset("web/server.mjs")], webEnv)
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => stop(0))
