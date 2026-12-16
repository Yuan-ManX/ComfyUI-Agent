import { execFileSync } from "node:child_process"
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs"
import { homedir, hostname } from "node:os"
import { join, sep } from "node:path"
import { pathToFileURL } from "node:url"

const identities = [homedir(), hostname(), process.cwd()].filter(
  (s) => s.length > 3 && s !== "localhost",
)
const privateName =
  /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|credentials\.json|id_(?:rsa|ed25519)|.*\.(?:pem|key|p12|pfx|log|bak|dump|sqlite3?|db|ckpt|pt|pth|gguf|safetensors))$/i
const absolute =
  /(?:\/(?:Users|home|root|Volumes|mnt|tmp|private\/var\/folders)\/[^/\s]+\/|[a-z]:[\\/]+Users[\\/]+|file:\/\/\/[\w])/i
const credential =
  /-----BEGIN (?:[\w ]+ )?PRIVATE KEY-----|\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{20,}|AKIA[A-Z0-9]{16}|https?:\/\/[^/\s:@]+:[^/\s@]+@|(?:api[_-]?key|app_token|password|authorization|secret)["']?\s*[:=]\s*["'][\w+./=-]{16,}["']/i

export function risk(name, bytes) {
  if (name.startsWith("data/") || (name !== ".env.example" && privateName.test(name)))
    return "private file"
  if (identities.some((v) => bytes.includes(v) || name.includes(v))) return "machine identity"
  const text = bytes.toString("utf8")
  if (
    name === ".env.example" &&
    text.split(/\r?\n/).some((line) => line && !/^[A-Z_][A-Z0-9_]*=$/.test(line))
  )
    return "nonempty configuration"
  if (absolute.test(text)) return "local path"
  if (
    credential.test(text) ||
    /^\s*(?:export\s+)?(?:LLM_API_KEY|COMFY_API_KEY|APP_TOKEN)[ \t]*=[ \t]*\S+/im.test(text)
  )
    return "credential"
}

// Dependencies include example text of their own. Check the final app for machine
// markers, private files and escaping links without reading external link targets.
export function verifyBundle(directory) {
  const root = realpathSync(directory)
  let files = 0
  const pending = [""]
  while (pending.length) {
    const dir = pending.pop()
    for (const file of readdirSync(join(root, dir))) {
      const name = join(dir, file)
      const path = join(root, name)
      const entry = lstatSync(path)
      if (entry.isSymbolicLink()) {
        if (!realpathSync(path).startsWith(root + sep)) throw Error("External bundle link")
        continue
      }
      if (entry.isDirectory()) {
        pending.push(name)
        continue
      }
      if (!entry.isFile() || privateName.test(name)) throw Error("Private bundle file")
      const bytes = readFileSync(path)
      if (identities.some((v) => bytes.includes(v) || name.includes(v)))
        throw Error("Machine identity in bundle")
      files++
    }
  }
  if (!files) throw Error("Empty application")
  console.log("Desktop privacy check passed", files)
}

function audit(mode) {
  const counts = new Map()
  let total = 0
  const report = (kind) => counts.set(kind, (counts.get(kind) || 0) + 1)
  function inspect(name, staged) {
    total++
    if (staged) {
      const kind = risk(name, staged)
      if (kind) report(kind)
      return
    }
    const entry = lstatSync(name, { throwIfNoEntry: false })
    if (!entry) {
      if (mode) throw Error()
      return
    }
    if (entry.isDirectory() && mode) {
      for (const file of readdirSync(name)) inspect(join(name, file))
      return
    }
    if (!entry.isFile()) return report("unexpected file type")
    const kind = risk(name.replaceAll("\\", "/"), readFileSync(name))
    if (kind) report(kind)
  }
  if (mode === "--pages") inspect("website/public")
  else if (mode === "--studio") inspect("web/dist")
  else if (!mode) {
    const git = (...args) =>
      execFileSync("git", args, { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 32 * 1024 * 1024 })
    const files = (...args) =>
      git(...args, "-z")
        .toString()
        .split("\0")
        .filter(Boolean)
    for (const name of files("ls-files", "--cached", "--others", "--exclude-standard")) inspect(name)
    // A staged version can still contain information removed from the working copy.
    for (const name of files("diff", "--name-only", "--diff-filter=MAD")) {
      if (git("ls-files", "--", name).length) inspect(name, git("show", ":" + name))
    }
  }
  if (!total) throw Error()
  if (counts.size) {
    console.error("Privacy check blocked", Object.fromEntries(counts))
    process.exitCode = 1
  } else console.log("Privacy check passed", total)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    audit(process.argv[2])
  } catch {
    console.error("Privacy check incomplete. Check the repository and build inputs.")
    process.exitCode = 1
  }
}
