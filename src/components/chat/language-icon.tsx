/**
 * Icon of a programming language or file type, chosen by file name or code block language.
 */

import languages from "@/assets/languages.json"
import { cn } from "@/lib/utils"

const ICONS = import.meta.glob<string>("@/assets/languages/*.svg", {
  eager: true,
  import: "default",
  query: "?url",
})

const names = new Map(Object.entries(languages.names))
const extensions = new Map(Object.entries(languages.extensions))
const aliases = new Map(Object.entries(languages.languages))

export function iconForFile(fileName: string): string {
  const name = fileName.toLowerCase()
  const known = names.get(name)
  if (known) return known
  const parts = name.split(".")
  for (let index = 1; index < parts.length; index++) {
    const icon = extensions.get(parts.slice(index).join("."))
    if (icon) return icon
  }
  return "file"
}

export function iconForLanguage(language: string): string {
  const name = language.toLowerCase()
  return aliases.get(name) ?? extensions.get(name) ?? "file"
}

export function LanguageIcon({
  icon,
  className,
}: {
  icon: string
  className?: string
}) {
  return (
    <img
      src={ICONS[`/src/assets/languages/${icon}.svg`]}
      alt=""
      className={cn("size-4 shrink-0", className)}
    />
  )
}
