/**
 * Creates latest.json for a release. Installed apps and the install scripts read it to find
 * the newest version. macOS may be missing, because it is added to a release later.
 * Usage: node update-manifest.mjs <folder with .sig files> <tag> <repository>
 */

import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

const [folder, tag, repository] = process.argv.slice(2)
const names = readdirSync(folder)

const PLATFORMS = {
  "windows-x86_64": "-setup.exe",
  "darwin-aarch64": ".app.tar.gz",
  "darwin-x86_64": ".app.tar.gz",
  "linux-x86_64": ".AppImage",
}

const platforms = Object.fromEntries(
  Object.entries(PLATFORMS).flatMap(([platform, ending]) => {
    const found = names.filter((name) => name.endsWith(`${ending}.sig`))
    if (found.length === 0 && platform.startsWith("darwin")) return []
    if (found.length !== 1) {
      throw new Error(`Expected one ${ending}.sig, found ${found.length}`)
    }
    const file = found[0].slice(0, -".sig".length)
    const signature = readFileSync(join(folder, found[0]), "utf8").trim()
    const url = `https://github.com/${repository}/releases/download/${tag}/${file}`
    return [[platform, { signature, url }]]
  })
)

const manifest = {
  version: tag.replace(/^v/, ""),
  notes: `https://github.com/${repository}/releases/tag/${tag}`,
  pub_date: new Date().toISOString(),
  platforms,
}
console.log(JSON.stringify(manifest, null, 2))
