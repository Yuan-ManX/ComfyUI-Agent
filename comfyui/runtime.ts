import type { Config } from "../api/config.ts"
import type { EnginePhase } from "../shared/types.ts"
import { launch, version } from "./install.ts"

export class Runtime {
  phase: EnginePhase
  private abort = new AbortController()
  private closing = false
  private task?: Promise<void>

  constructor(
    private cfg: Config,
    private boot = launch,
  ) {
    this.phase = cfg.engine === "managed" ? "source" : cfg.engine
  }

  start() {
    if (this.cfg.engine !== "managed" || this.task || this.abort.signal.aborted) return false
    const { signal } = this.abort
    this.task = this.boot(new URL(this.cfg.comfy).port, signal, (stage) => {
      this.phase = stage
      console.log("ComfyUI", version, stage)
    })
      .catch(() => {
        if (!signal.aborted) console.error("ComfyUI", this.phase, "failed")
      })
      .finally(() => {
        this.task = undefined
        if (!signal.aborted) this.phase = "failed"
      })
    return true
  }

  async restart() {
    if (this.closing || this.abort.signal.aborted || this.cfg.engine !== "managed") return false
    this.phase = "starting"
    this.abort.abort()
    await this.task
    if (this.closing) return false
    this.abort = new AbortController()
    return this.start()
  }
  async close() {
    this.closing = true
    this.abort.abort()
    await this.task
  }
}
