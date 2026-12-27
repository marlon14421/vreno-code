/**
 * Colored slider for the effort of the selected model. It offers exactly the levels the
 * model reports, so the number of steps differs from model to model.
 */

import { ChevronDownIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { InputGroupButton } from "@/components/ui/input-group"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Slider } from "@/components/ui/slider"
import { effortColor, effortGradient } from "@/lib/effort"
import { effortLabel } from "@/lib/format"
import { useApp, useSelection } from "@/lib/store"
import { cn } from "@/lib/utils"

export function EffortPicker() {
  const { providerId, config } = useSelection()
  const catalog = useApp((state) => state.catalogs[providerId ?? ""])
  const configure = useApp((state) => state.configure)
  const model = catalog?.models.find(({ id }) => id === config.model)
  const efforts = model?.efforts ?? []
  const standard = model?.defaultEffort ?? null
  if (efforts.length === 0) return null

  const last = efforts.length - 1
  const index = config.effort ? efforts.indexOf(config.effort) : -1
  const color =
    index < 0
      ? "var(--muted-foreground)"
      : effortColor(efforts[index], index / Math.max(1, last))
  const label = index < 0 ? "Default" : effortLabel(efforts[index])

  return (
    <Popover>
      <PopoverTrigger
        render={<InputGroupButton aria-label={`Effort: ${label}`} />}
      >
        <EffortBars level={(index + 1) / efforts.length} color={color} />
        <span style={{ color }}>{label}</span>
        <ChevronDownIcon data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 gap-3 p-3">
        <div className="flex h-6 items-center justify-between">
          <PopoverTitle>
            Effort{" "}
            <span className="transition-colors" style={{ color }}>
              {label}
            </span>
          </PopoverTitle>
          {config.effort !== standard && (
            <Button
              variant="ghost"
              size="xs"
              className="text-muted-foreground"
              onClick={() => configure({ effort: standard })}
            >
              Use default
            </Button>
          )}
        </div>
        <div
          className="relative"
          style={
            {
              "--effort": color,
              "--effort-scale": effortGradient(efforts),
              "--effort-fill": Math.max(0.01, index / Math.max(1, last)),
            } as React.CSSProperties
          }
        >
          <Slider
            aria-label="Effort"
            min={0}
            max={Math.max(1, last)}
            step={1}
            value={[Math.max(0, index)]}
            onValueChange={(value) => {
              const next = Array.isArray(value) ? value[0] : value
              if (efforts[next]) configure({ effort: efforts[next] })
            }}
            className={cn("effort-slider", index < 0 && "opacity-60")}
          />
        </div>
        <div className="flex justify-between">
          {efforts.map((effort, position) => (
            <button
              key={effort}
              type="button"
              title={effortLabel(effort)}
              aria-label={effortLabel(effort)}
              aria-pressed={position === index}
              className="flex size-4 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => configure({ effort })}
            >
              <span
                className={cn(
                  "size-1.5 rounded-full transition-transform",
                  position === index && "scale-150"
                )}
                style={{
                  backgroundColor: effortColor(
                    effort,
                    position / Math.max(1, last)
                  ),
                }}
              />
            </button>
          ))}
        </div>
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Faster</span>
          <span>Smarter</span>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function EffortBars({ level, color }: { level: number; color: string }) {
  return (
    <span aria-hidden="true" className="flex h-3 items-end gap-0.5">
      {[0.25, 0.5, 0.75, 1].map((step) => (
        <span
          key={step}
          className="w-0.5 rounded-full bg-current transition-colors"
          style={{
            height: `${step * 100}%`,
            color: level >= step - 0.125 ? color : "var(--divider)",
          }}
        />
      ))}
    </span>
  )
}
