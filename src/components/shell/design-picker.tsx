/**
 * Choice of the color design. Every option is a small picture of the app in its own colors.
 */

import { SnowflakeIcon } from "lucide-react"

import { useTheme } from "@/components/theme-provider"
import { Badge } from "@/components/ui/badge"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { DESIGNS, toDesign } from "@/lib/designs"

export function DesignPicker({ labelledBy }: { labelledBy: string }) {
  const { design, setDesign } = useTheme()
  return (
    <ToggleGroup
      aria-labelledby={labelledBy}
      spacing={2}
      className="grid w-full grid-cols-3"
      value={[design]}
      onValueChange={([next]) => next && setDesign(toDesign(next))}
    >
      {DESIGNS.map(({ id, name, ...design }) => (
        <ToggleGroupItem
          key={id}
          value={id}
          className="group/design h-auto flex-col items-stretch gap-1.5 p-1.5"
        >
          <span
            data-design={id}
            aria-hidden="true"
            className="flex h-20 overflow-hidden rounded-md border bg-background ring-ring group-aria-pressed/design:ring-2"
          >
            <span className="flex w-1/3 flex-col gap-1.5 border-r bg-sidebar p-2">
              <span className="h-1.5 w-3/4 rounded-full bg-foreground" />
              <span className="h-2.5 rounded-sm bg-sidebar-accent" />
              <span className="h-1.5 w-2/3 rounded-full bg-muted-foreground" />
            </span>
            <span className="flex flex-1 flex-col justify-between bg-(image:--glow) p-2">
              <span className="flex flex-col gap-1.5">
                <span className="ml-auto h-2.5 w-1/2 rounded-sm bg-muted" />
                <span className="h-1.5 w-3/4 rounded-full bg-muted-foreground" />
              </span>
              <span className="flex justify-end rounded-sm border bg-card p-1">
                <span className="size-2.5 rounded-xs bg-primary" />
              </span>
            </span>
          </span>
          <span className="flex h-5 items-center justify-center gap-1.5 text-xs">
            {name}
            {"event" in design && (
              <Badge className="h-5 px-1.5">
                <SnowflakeIcon />
                Event
              </Badge>
            )}
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
