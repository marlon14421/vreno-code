/**
 * Compact unified diff with colored lines, plus the added and removed counter.
 */

import type { FileChange } from "@/lib/types"
import { cn } from "@/lib/utils"

const MAX_LINES = 400

export function DiffStat({
  added,
  removed,
}: {
  added: number
  removed: number
}) {
  if (!added && !removed) return null
  return (
    <span className="flex shrink-0 gap-1.5 font-mono text-xs tabular-nums">
      {added > 0 && <span className="text-success">+{added}</span>}
      {removed > 0 && <span className="text-destructive">−{removed}</span>}
    </span>
  )
}

export function DiffView({ file }: { file: FileChange }) {
  const lines = file.diff.trimEnd().split("\n")
  return (
    <pre className="max-h-80 overflow-auto py-2 font-mono text-xs leading-5">
      <code className="block w-max min-w-full">
        {lines.slice(0, MAX_LINES).map((line, index) => (
          <span
            key={index}
            className={cn(
              "block px-3",
              line.startsWith("+") && "bg-success/10 text-success",
              line.startsWith("-") && "bg-destructive/10 text-destructive",
              line.startsWith("@@") && "text-muted-foreground"
            )}
          >
            {line || " "}
          </span>
        ))}
        {lines.length > MAX_LINES && (
          <span className="block px-3 text-muted-foreground">
            {lines.length - MAX_LINES} more lines
          </span>
        )}
      </code>
    </pre>
  )
}
