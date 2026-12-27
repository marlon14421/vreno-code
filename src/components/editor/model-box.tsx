/**
 * Box at the bottom of the left sidebar in the code mode: the model, its context and the
 * limits of the account. Only the name stays visible when it is closed.
 */

import { ChevronDownIcon } from "lucide-react"

import { AccountBadge } from "@/components/providers/account-badge"
import { ModelIcon } from "@/components/providers/model-icon"
import { ProviderIcon } from "@/components/providers/provider-icon"
import { Session } from "@/components/shell/session-info"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { AUTO } from "@/lib/auto"
import { useApp, useSelection } from "@/lib/store"

export function ModelBox() {
  const { providerId, config } = useSelection()
  const isOpen = useApp((state) => state.editorLayout.showInfo)
  const update = useApp((state) => state.updateLayout)
  const hasAccount = useApp((state) =>
    Boolean(state.accounts[providerId ?? ""])
  )
  const model = useApp((state) =>
    state.catalogs[providerId ?? ""]?.models.find(
      ({ id }) => id === config.model
    )
  )
  if (!providerId) return null
  const name = providerId === AUTO ? "Auto" : (model?.name ?? "No model")
  return (
    <Collapsible
      open={isOpen}
      onOpenChange={(showInfo) => update({ showInfo })}
      data-surface="card"
      className="shrink-0 overflow-hidden text-xs"
    >
      <CollapsibleTrigger className="group/info flex h-9 w-full items-center gap-2 rounded-2xl px-3 outline-none hover:bg-(--fill-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
        {model ? (
          <ModelIcon
            model={`${model.id} ${model.name}`}
            providerId={providerId}
          />
        ) : (
          <ProviderIcon id={providerId} />
        )}
        <span className="truncate font-medium" title={name}>
          {name}
        </span>
        <ChevronDownIcon className="ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform group-aria-expanded/info:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-3 px-3 pt-1 pb-3">
        {hasAccount && (
          <div className="flex items-center justify-between gap-2">
            Account
            <AccountBadge id={providerId} />
          </div>
        )}
        <Session />
      </CollapsibleContent>
    </Collapsible>
  )
}
