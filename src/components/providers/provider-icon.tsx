/**
 * Logo of an agent. Single-color logos follow the text color, so they stay visible in the
 * light and the dark theme. Agents without a logo get a neutral robot icon.
 */

import { BotIcon, SparklesIcon, WebhookIcon } from "lucide-react"

import { Logo } from "@/components/shell/logo"
import { AUTO } from "@/lib/auto"
import { OWN } from "@/lib/extensions"
import { Logotype } from "@/components/providers/logotype"
import { cn } from "@/lib/utils"

const LOGOS = import.meta.glob<string>("@/assets/providers/*.svg", {
  eager: true,
  import: "default",
  query: "?url",
})

const SINGLE_COLOR = new Set([
  "opencode",
  "kimi",
  "grok",
  "copilot",
  "cursor",
  "goose",
  "cline",
  "kilo",
])

export function ProviderIcon({
  id,
  className,
}: {
  id: string
  className?: string
}) {
  const logo = LOGOS[`/src/assets/providers/${id}.svg`]
  const size = cn("size-4 shrink-0", className)
  if (id === OWN) return <Logo className={size} />
  if (!logo) {
    const Icon =
      id === AUTO
        ? SparklesIcon
        : id.startsWith("custom-")
          ? WebhookIcon
          : BotIcon
    return <Icon className={size} />
  }
  return (
    <Logotype source={logo} isPlain={SINGLE_COLOR.has(id)} className={size} />
  )
}
