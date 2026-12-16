import test from "node:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import assert from "node:assert/strict"
import { risk, verifyBundle } from "../scripts/audit.mjs"

test("发布扫描区分模板、路径、凭据与源代码", () => {
  const check = (name, text = "") => risk(name, Buffer.from(text))
  assert.equal(check(".env.example", "LLM_API_KEY=\n"), undefined)
  assert.equal(check(".env.example", "LLM_API_KEY=example\n"), "nonempty configuration")
  assert.equal(check("api/data/store.ts"), undefined)
  for (const name of [".env", "data/store.db", "test/.env.local", "model.safetensors", "example.key"])
    assert.equal(check(name), "private file")
  assert.equal(check("example.txt", ["", "Users", "example", "demo"].join("/")), "local path")
  assert.equal(check("example.txt", "sk-" + "x".repeat(32)), "credential")
  assert.equal(check("example.txt", "mask-" + "x".repeat(32)), undefined)
})

test("桌面构建检查实际文件且错误不回显内容", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "studio-test-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, "example"), process.cwd())
  assert.throws(() => verifyBundle(dir), { message: "Machine identity in bundle" })
  writeFileSync(join(dir, "example"), "safe")
  writeFileSync(join(dir, ".env"), "")
  assert.throws(() => verifyBundle(dir), { message: "Private bundle file" })
})
