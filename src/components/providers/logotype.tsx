/**
 * Logo from a file. Single-color logos follow the text color, so they stay visible in every
 * design.
 */

import { cn } from "@/lib/utils"

export function Logotype({
  source,
  isPlain,
  className,
}: {
  source: string
  isPlain: boolean
  className?: string
}) {
  if (!isPlain) return <img src={source} alt="" className={className} />
  return (
    <span
      aria-hidden="true"
      style={{ maskImage: `url("${source}")` }}
      className={cn(
        "inline-block bg-foreground mask-contain mask-center mask-no-repeat",
        className
      )}
    />
  )
}
