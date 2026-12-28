/**
 * Collapsible group of the overview with a count, a hint on the right and a manage button.
 */

import type { ReactNode } from "react"
import { ChevronRightIcon, SettingsIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"

export function PanelGroup({
  title,
  count,
  hint,
  pinned,
  onManage,
  children,
}: {
  title: string
  count: number
  hint?: ReactNode
  /** Stays visible while the group is closed. */
  pinned?: ReactNode
  onManage: () => void
  children: ReactNode
}) {
  return (
    <Collapsible>
      <div className="flex items-center gap-1">
        <CollapsibleTrigger className="group/section flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground transition-transform group-aria-expanded/section:rotate-90" />
          {title}
          <span className="text-muted-foreground tabular-nums">{count}</span>
          {hint && <span className="ml-auto flex pr-1">{hint}</span>}
        </CollapsibleTrigger>
        <Button
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground"
          aria-label={`Manage ${title}`}
          onClick={onManage}
        >
          <SettingsIcon />
        </Button>
      </div>
      {pinned}
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  )
}
