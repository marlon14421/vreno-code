/**
 * Shows how an agent is paid for: a plan with its name, an API or a local model.
 */

import { Badge } from "@/components/ui/badge"
import { useApp } from "@/lib/store"

const KINDS = { plan: "Plan", api: "API", local: "Local" }

export function AccountBadge({ id }: { id: string }) {
  const account = useApp((state) => state.accounts[id])
  if (!account) return null
  const { kind, label } = account
  return (
    <Badge variant="outline" title={label ?? undefined}>
      {KINDS[kind]}
      {label && (
        <span className="max-w-24 truncate font-normal text-muted-foreground">
          {label}
        </span>
      )}
    </Badge>
  )
}
