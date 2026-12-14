import { createServer } from "./server.ts"
const { app } = createServer()
await app.listen({ host: "127.0.0.1", port: 7000 })
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => void app.close())
