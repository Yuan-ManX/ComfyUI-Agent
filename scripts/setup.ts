import { prepare, version } from "../comfyui/install.ts"
const controller = new AbortController()
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => controller.abort())
try {
  await prepare(controller.signal, (stage) => console.log("ComfyUI", version, stage))
  console.log("ComfyUI", version, "installed")
} catch {
  console.error("ComfyUI setup failed. Check the last stage, network and Python environment.")
  process.exitCode = 1
}
