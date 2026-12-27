/**
 * Usage of the current chat: permission, context and the limits of the account.
 */

import { Progress, ProgressLabel } from "@/components/ui/progress"
import { MODES, resetTime, tokens } from "@/lib/format"
import { useApp, useSelection } from "@/lib/store"
import type { Limit } from "@/lib/types"

export function Session() {
  const { providerId, config } = useSelection()
  const usage = useApp(
    (state) =>
      state.chats.find(({ id }) => id === state.activeChatId)?.usage ?? null
  )
  const model = useApp((state) =>
    state.catalogs[providerId ?? ""]?.models.find(
      ({ id }) => id === config.model
    )
  )
  const limits = useApp((state) => state.limits[providerId ?? ""])
  const window = usage?.window ?? model?.contextWindow ?? null
  return (
    <section className="flex flex-col gap-3 text-xs">
      <div className="flex justify-between gap-2">
        <span>Permission</span>
        <span className="text-muted-foreground">
          {MODES[config.mode].label}
        </span>
      </div>
      <Meter
        label="Context"
        value={usage && window ? (usage.used / window) * 100 : 0}
        detail={`${tokens(usage?.used ?? 0)}${window ? ` / ${tokens(window)}` : ""}`}
      />
      {limits?.fiveHour && (
        <LimitMeter label="5-hour limit" limit={limits.fiveHour} />
      )}
      {limits?.weekly && (
        <LimitMeter label="Weekly limit" limit={limits.weekly} />
      )}
    </section>
  )
}

function LimitMeter({ label, limit }: { label: string; limit: Limit }) {
  const resets = resetTime(limit)
  return (
    <Meter
      label={label}
      value={limit.percent}
      detail={`${Math.round(limit.percent)} %${resets ? ` · resets ${resets}` : ""}`}
    />
  )
}

function Meter({
  label,
  value,
  detail,
}: {
  label: string
  value: number
  detail: string
}) {
  return (
    <Progress value={Math.min(100, value)} className="gap-1.5">
      <ProgressLabel className="text-xs font-normal">{label}</ProgressLabel>
      <span className="ml-auto text-muted-foreground tabular-nums">
        {detail}
      </span>
    </Progress>
  )
}
