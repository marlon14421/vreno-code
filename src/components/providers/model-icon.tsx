/**
 * Logo of the company that makes a model. Unknown models show the logo of their provider.
 */

import { Logotype } from "@/components/providers/logotype"
import { ProviderIcon } from "@/components/providers/provider-icon"
import { makerOf } from "@/lib/models"
import { cn } from "@/lib/utils"

const LOGOS = import.meta.glob<string>("@/assets/models/*.svg", {
  eager: true,
  import: "default",
  query: "?url",
})

const SINGLE_COLOR = new Set([
  "grok",
  "ibm",
  "kimi",
  "nousresearch",
  "openai",
  "xiaomimimo",
  "zai",
])

export function ModelIcon({
  model,
  providerId,
  className,
}: {
  model: string
  providerId: string
  className?: string
}) {
  const maker = makerOf(model, providerId)
  const logo = LOGOS[`/src/assets/models/${maker}.svg`]
  if (!maker || !logo) {
    return <ProviderIcon id={providerId} className={className} />
  }
  return (
    <Logotype
      source={logo}
      isPlain={SINGLE_COLOR.has(maker)}
      className={cn("size-4 shrink-0", className)}
    />
  )
}
