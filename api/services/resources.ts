import { lstat, mkdir, readdir, rename } from "node:fs/promises"
import { join, resolve } from "node:path"
import { z } from "zod"
import { modelFolders, type Resource } from "../../shared/types.ts"
import { Problem } from "../errors.ts"

const nameSchema = z
  .string()
  .max(220)
  .regex(/^[\p{L}\p{N}_][\p{L}\p{N}_. ()+-]*[\p{L}\p{N}_-]$/u)
  .refine((s) => !/^(__pycache__|agent_bridge|__init__)(\.|$)/i.test(s))
const change = z.strictObject({
  name: nameSchema,
  kind: z.enum([...modelFolders, "custom_nodes"]),
  state: z.enum(["installed", "disabled", "inbox"]),
  confirmCode: z.boolean().optional(),
})
const stat = async (path: string) =>
  lstat(path).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== "ENOENT") throw e
    return undefined
  })

// Only move items that a local operator placed in the inbox. No URLs or shell commands.
export class Resources {
  private writing = false
  constructor(private root = resolve("data/comfyui")) {}
  private async directory(state: Resource["state"], kind: Resource["kind"], create = false) {
    const parts =
      state === "inbox"
        ? ["inbox"]
        : state === "disabled"
          ? ["disabled", kind]
          : kind === "custom_nodes"
            ? [kind]
            : ["models", kind]
    let path = this.root
    for (const part of ["", ...parts]) {
      path = join(path, part)
      const info = await stat(path)
      if (!info && create) await mkdir(path, { recursive: true })
      else if (!info) return undefined
      else if (!info.isDirectory()) throw new Problem(403, "资源目录必须是本地普通目录")
    }
    return path
  }
  private async entry(
    dir: string,
    name: string,
    kind: Resource["kind"],
    state: Resource["state"],
  ): Promise<Resource | undefined> {
    if (!nameSchema.safeParse(name).success) return
    const path = join(dir, name)
    const info = await stat(path)
    if (!info) return
    if (kind === "custom_nodes") {
      if (info.isDirectory()) {
        if (!(await stat(join(path, "__init__.py")))?.isFile()) return
      } else if (!info.isFile() || !name.endsWith(".py")) return
    } else if (!info.isFile() || !name.endsWith(".safetensors")) return
    return {
      name,
      kind,
      state,
      dependencies: info.isDirectory() && !!(await stat(join(path, "requirements.txt")))?.isFile(),
    }
  }
  async list() {
    const items: Resource[] = []
    for (const state of ["inbox", "installed", "disabled"] as const) {
      for (const kind of [...modelFolders, "custom_nodes"] as const) {
        if (state === "inbox" && kind !== "checkpoints" && kind !== "custom_nodes") continue
        const dir = await this.directory(state, kind)
        if (!dir) continue
        for (const name of await readdir(dir)) {
          const item = await this.entry(dir, name, kind, state)
          if (item) items.push(item)
        }
      }
    }
    return items
  }
  async move(input: unknown) {
    const { name, kind, state, confirmCode } = change.parse(input)
    if (this.writing) throw new Problem(409, "正在管理其他资源")
    if (kind === "custom_nodes" && state !== "installed" && !confirmCode)
      throw new Problem(400, "请确认此插件来源可信")
    this.writing = true
    try {
      const dir = await this.directory(state, kind)
      if (!dir || !(await this.entry(dir, name, kind, state)))
        throw new Problem(404, "未找到可管理的资源")
      const next = state === "installed" ? "disabled" : "installed"
      const dest = await this.directory(next, kind, true)
      if (!dest || (await stat(join(dest, name)))) throw new Problem(409, "存在同名资源，未覆盖")
      await rename(join(dir, name), join(dest, name))
      return { state: next, restart: kind === "custom_nodes" }
    } finally {
      this.writing = false
    }
  }
}
