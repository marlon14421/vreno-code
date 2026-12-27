/**
 * List that opens above the prompt box, used for skills after / and for files, folders
 * and chats after @.
 */

import { useEffect, useRef } from "react"

import { cn } from "@/lib/utils"

export interface Suggestion {
  key: string
  label: string
  detail?: string
  icon?: React.ReactNode
  trailing?: React.ReactNode
  pick: () => void
  open?: () => void
}

export function SuggestionMenu({
  label,
  items,
  active,
}: {
  label: string
  items: Suggestion[]
  active: number
}) {
  const current = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest" })
  }, [active])
  return (
    <div
      role="listbox"
      aria-label={label}
      data-surface="menu"
      className="absolute inset-x-0 bottom-full z-20 mb-2 max-h-80 overflow-y-auto border bg-popover p-1.5 shadow-md"
    >
      {items.length === 0 && (
        <p className="p-2 text-sm text-muted-foreground">Nothing found.</p>
      )}
      {items.map((item, index) => (
        <button
          key={item.key}
          ref={index === active ? current : undefined}
          type="button"
          role="option"
          aria-selected={index === active}
          tabIndex={-1}
          className={cn(
            "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted",
            index === active && "bg-muted"
          )}
          onMouseDown={(event) => event.preventDefault()}
          onClick={item.pick}
        >
          {item.icon}
          <span className="max-w-[60%] shrink-0 truncate">{item.label}</span>
          <span className="flex-1 truncate text-xs text-muted-foreground">
            {item.detail}
          </span>
          {item.trailing}
        </button>
      ))}
    </div>
  )
}
