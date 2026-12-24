import { createServer } from "./server.ts"
try {
  const { app, renderEngine } = createServer()
  await app.listen({ host: "127.0.0.1", port: 7100 })
  renderEngine.runtime.start()
  for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => void app.close())
} catch {
  console.error("Studio API startup failed. Check configuration, database and API port.")
  process.exit(1)
}
