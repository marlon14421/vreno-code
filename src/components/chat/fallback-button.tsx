/**
 * Turns the automatic fallback on or off: when a model fails or reaches its limit, another
 * model of the same strength carries on.
 */

import { RouteIcon } from "lucide-react"

import { InputGroupButton } from "@/components/ui/input-group"
import { useApp } from "@/lib/store"
import { cn } from "@/lib/utils"

export function FallbackButton() {
  const isOn = useApp((state) => state.routing.fallback)
  const update = useApp((state) => state.updateRouting)
  return (
    <InputGroupButton
      role="switch"
      aria-checked={isOn}
      title={
        isOn
          ? "Fallback is on\nIf a model fails or reaches its limit, an equally strong one carries on. It gets the conversation of this chat."
          : "Fallback is off\nTurn it on so that an equally strong model carries on when one fails or reaches its limit."
      }
      onClick={() => update({ fallback: !isOn })}
    >
      <RouteIcon data-icon="inline-start" className="hidden @[26rem]:block" />
      <span>
        Fallback{" "}
        <span className={cn(isOn ? "text-success" : "text-destructive")}>
          {isOn ? "on" : "off"}
        </span>
      </span>
    </InputGroupButton>
  )
}
