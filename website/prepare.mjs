import { readFile, writeFile } from "node:fs/promises"
const root = new URL("./node_modules/@comfyorg/litegraph/", import.meta.url)
const license = await readFile(new URL("LICENSE", root), "utf8")
const module = await readFile(new URL("dist/litegraph.es.js", root), "utf8")
await writeFile(
  new URL("./public/scripts/litegraph.js", import.meta.url),
  "/*\n" + license + "\n*/\n" + module.replace(/\/\/# sourceMappingURL=.*/, ""),
)
