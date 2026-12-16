import { verifyBundle } from "../scripts/audit.mjs"
import { execFileSync } from "node:child_process"
import {
  cpSync,
  lstatSync,
  realpathSync,
  readdirSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { join, resolve } from "node:path"

if (process.platform !== "darwin")
  throw Error("The desktop target requires macOS with Xcode Command Line Tools.")
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: "inherit", ...opts })
const output = resolve("desktop/dist")
mkdirSync(output, { recursive: true })
const tmp = mkdtempSync(join(output, "build-"))
const bundle = join(tmp, "ComfyUI-Agent.app")
const contents = join(bundle, "Contents")
const resources = join(contents, "Resources")
const studio = join(resources, "studio")
const exe = join(contents, "MacOS", "ComfyUI-Agent")
try {
  mkdirSync(join(contents, "MacOS"), { recursive: true })
  mkdirSync(join(resources, "bin"), { recursive: true })
  mkdirSync(studio)
  run("swiftc", ["desktop/main.swift", "-module-cache-path", join(tmp, "swift-cache"), "-O", "-o", exe])
  const icon = join(tmp, "AppIcon.iconset")
  mkdirSync(icon)
  for (const size of [16, 32, 128, 256, 512])
    for (const ratio of [1, 2]) {
      run(
        "sips",
        [
          "-Z",
          String(size * ratio),
          "docs/brand/logo.png",
          "--out",
          join(icon, "icon_" + size + "x" + size + (ratio === 2 ? "@2x" : "") + ".png"),
        ],
        { stdio: "ignore" },
      )
    }
  run("iconutil", ["-c", "icns", icon, "-o", join(resources, "AppIcon.icns")])
  writeFileSync(
    join(contents, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>org.comfyui-agent.studio</string>
<key>CFBundleExecutable</key><string>ComfyUI-Agent</string>
<key>CFBundleName</key><string>ComfyUI-Agent</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>`,
  )
  cpSync(process.execPath, join(resources, "bin/node"))
  cpSync(execFileSync("which", ["uv"], { encoding: "utf8" }).trim(), join(resources, "bin/uv"), {
    dereference: true,
  })
  // Explicit allowlist keeps workspace data, credentials and build tools out of the app.
  const root = realpathSync(".")
  for (const name of [
    "agent/index.ts",
    "agent/local.ts",
    "agent/node-ops.ts",
    "agent/privacy.ts",
    "agent/tools.ts",
    "agent/workflow.ts",
    "api/config.ts",
    "api/errors.ts",
    "api/main.ts",
    "api/schema.ts",
    "api/server.ts",
    "api/data/store.ts",
    "api/routes/resources.ts",
    "api/routes/sessions.ts",
    "api/routes/studio.ts",
    "api/services/comfy.ts",
    "api/services/jobs.ts",
    "api/services/resources.ts",
    "comfyui/install.ts",
    "comfyui/runtime.ts",
    "comfyui/agent_bridge/__init__.py",
    "comfyui/agent_bridge/js/bridge.js",
    "shared/types.ts",
    "scripts/start.mjs",
    "web/server.mjs",
    "web/package.json",
    "web/dist/index.html",
    "web/dist/icon.svg",
    "web/dist/icon.png",
    "web/dist/logo.svg",
    "web/dist/apple-touch-icon.png",
    ...["dusk", "echo", "gallery", "gallery2", "orbit", "tide"].map(
      (name) => "web/dist/" + name + ".webp",
    ),
    ...readdirSync("web/dist/assets")
      .filter((name) => /^(?:index|canvas)-[\w-]+\.(?:css|js)$/.test(name))
      .map((name) => "web/dist/assets/" + name),
    "package.json",
    "package-lock.json",
    "LICENSE",
  ]) {
    if (!lstatSync(name).isFile() || realpathSync(name) !== join(root, name))
      throw Error("Unexpected bundle input")
    cpSync(name, join(studio, name))
  }
  run(
    "npm",
    [
      "ci",
      "--omit=dev",
      "--workspaces=false",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--prefer-offline",
    ],
    { cwd: studio },
  )
  run("codesign", ["--force", "--sign", "-", bundle])
  run("codesign", ["--verify", "--strict", bundle])
  verifyBundle(bundle)
  const dest = join(output, "ComfyUI-Agent.app")
  rmSync(dest, { recursive: true, force: true })
  renameSync(bundle, dest)
  console.log("desktop/dist/ComfyUI-Agent.app")
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
