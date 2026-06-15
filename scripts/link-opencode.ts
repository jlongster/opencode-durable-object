import { lstat, mkdir, rm, symlink } from "node:fs/promises"
import path from "node:path"

const opencodeRoot = process.env.OPENCODE_ROOT ?? path.resolve(import.meta.dir, "../../opencode")
const scope = path.resolve(import.meta.dir, "../node_modules/@opencode-ai")

await mkdir(scope, { recursive: true })

for (const name of ["core", "llm", "effect-drizzle-sqlite"]) {
  const source = path.join(opencodeRoot, "packages", name)
  const target = path.join(scope, name)

  await lstat(source)
  await rm(target, { recursive: true, force: true })
  await symlink(source, target, "dir")
  console.log(`${target} -> ${source}`)
}
