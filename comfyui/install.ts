import { fileURLToPath } from "node:url"
import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { setTimeout as delay } from "node:timers/promises"

export const version = "0.49.0"
const digest = "51868dcbf3f88a8eaa6f5f4d9d302f36d306ac916adce5eaff59b3e7bffc7ba6"
const base = resolve("data/comfyui")
const engine = resolve("data/engine")
const source = join(engine, "ComfyUI-" + version)
const venv = join(engine, "venv")
const python = join(venv, process.platform === "win32" ? "Scripts/python.exe" : "bin/python")
export type Stage = "source" | "dependencies" | "starting"

// Neither installers nor third-party nodes need the studio's access or model credentials.
export function engineEnv(env: NodeJS.ProcessEnv) {
  const allowed =
    /^(PATH|HOME|USER|TEMP|TMP|TMPDIR|LANG|LC_\w+|SYSTEMROOT|WINDIR|PATHEXT|APPDATA|LOCALAPPDATA|USERPROFILE|PROGRAMDATA|PROGRAMFILES.*|COMSPEC|NUMBER_OF_PROCESSORS|PROCESSOR_ARCHITECTURE|HTTPS?_PROXY|NO_PROXY|SSL_CERT_FILE|CUDA_\w+|HIP_VISIBLE_DEVICES|ROCR_VISIBLE_DEVICES|PYTORCH_\w+)$/i
  return Object.fromEntries(Object.entries(env).filter(([name]) => allowed.test(name)))
}

function run(command: string, args: string[], signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((ok, fail) => {
    const child = spawn(command, args, { stdio: "ignore", env: engineEnv(process.env) })
    const stop = () => {
      child.kill("SIGTERM")
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000)
      timer.unref()
      child.once("close", () => clearTimeout(timer))
    }
    signal.addEventListener("abort", stop, { once: true })
    child.on("error", fail)
    child.once("close", (code) => {
      signal.removeEventListener("abort", stop)
      if (code === 0) ok()
      else fail(new Error("Engine process exited with " + code))
    })
  })
}

export function verifySource(bytes: Uint8Array) {
  if (createHash("sha256").update(bytes).digest("hex") !== digest)
    throw Error("ComfyUI source checksum mismatch")
}

async function download(signal: AbortSignal) {
  const url = "https://codeload.github.com/Comfy-Org/ComfyUI/tar.gz/refs/tags/v" + version
  for (let retry = 0; ; retry++) {
    try {
      const response = await fetch(url, {
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(900000)]),
      })
      if (!response.ok) throw Error("Source download HTTP " + response.status)
      return new Uint8Array(await response.arrayBuffer())
    } catch (error) {
      if (retry >= 2 || signal.aborted) throw error
      await delay(2000, undefined, { signal })
    }
  }
}

async function installSource(signal: AbortSignal) {
  if (existsSync(join(source, "main.py"))) return
  const staging = await mkdtemp(join(engine, "install-"))
  try {
    const archive = join(staging, "source.tar.gz")
    const bytes = await download(signal)
    verifySource(bytes)
    await writeFile(archive, bytes)
    await run("tar", ["-xzf", archive, "-C", staging], signal)
    await rename(join(staging, "ComfyUI-" + version), source)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

async function dependencies(signal: AbortSignal) {
  const stamp = join(venv, ".comfy-version")
  const requirements = join(source, "requirements.txt")
  if (existsSync(python) && (await readFile(stamp, "utf8").catch(() => "")) === digest) return
  const uv = await run("uv", ["--version"], signal).then(
    () => true,
    () => false,
  )
  if (!existsSync(python)) {
    if (uv) await run("uv", ["venv", "--python", "3.11", venv], signal)
    else {
      const command = process.platform === "win32" ? "python" : "python3"
      await run(
        command,
        [
          "-c",
          "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 'Install uv or Python 3.11+')",
        ],
        signal,
      )
      await run(command, ["-m", "venv", venv], signal)
    }
  }
  if (uv) {
    const backend = process.platform === "darwin" ? [] : ["--torch-backend", "auto"]
    await run("uv", ["pip", "install", "--python", python, ...backend, "-r", requirements], signal)
  } else {
    await run(python, ["-m", "ensurepip"], signal)
    await run(python, ["-m", "pip", "install", "-r", requirements], signal)
  }
  await writeFile(stamp, digest)
}

export async function prepare(signal: AbortSignal, phase: (s: Stage) => void) {
  phase("source")
  await mkdir(engine, { recursive: true })
  await installSource(signal)
  phase("dependencies")
  await dependencies(signal)
  signal.throwIfAborted()
  for (const dir of [
    "inbox",
    "models/checkpoints",
    "input",
    "output",
    "user",
    "custom_nodes/agent_bridge/js",
  ])
    await mkdir(join(base, dir), { recursive: true })
  for (const file of ["__init__.py", "js/bridge.js"])
    await copyFile(
      fileURLToPath(new URL("./agent_bridge/" + file, import.meta.url)),
      join(base, "custom_nodes/agent_bridge", file),
    )
}

export async function launch(port: string, signal: AbortSignal, phase: (s: Stage) => void) {
  await prepare(signal, phase)
  phase("starting")
  const args = [
    join(source, "main.py"),
    "--base-directory",
    base,
    "--listen",
    "127.0.0.1",
    "--port",
    port,
    "--disable-auto-launch",
  ]
  const gpu =
    "import torch,sys; sys.exit(0 if torch.cuda.is_available() or torch.backends.mps.is_available() else 1)"
  if (
    process.env.COMFY_DEVICE === "cpu" ||
    !(await run(python, ["-c", gpu], signal).then(
      () => true,
      () => false,
    ))
  )
    args.push("--cpu")
  await run(python, args, signal)
}
