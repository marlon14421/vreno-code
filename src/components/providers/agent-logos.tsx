/**
 * Logos of all agents that share an extension, side by side.
 */

import { ProviderIcon } from "@/components/providers/provider-icon"
import { OWN } from "@/lib/extensions"
import { useApp } from "@/lib/store"

export function AgentLogos({
  ids,
  className,
}: {
  ids: string[]
  className?: string
}) {
  const providers = useApp((state) => state.providers)
  const names = ids
    .map((id) =>
      id === OWN
        ? "Vreno Code"
        : (providers.find((provider) => provider.id === id)?.name ?? id)
    )
    .join(", ")
  return (
    <span
      role="img"
      aria-label={names}
      title={names}
      className="inline-flex shrink-0 items-center gap-1"
    >
      {ids.map((id) => (
        <ProviderIcon key={id} id={id} className={className} />
      ))}
    </span>
  )
}
