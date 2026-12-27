/**
 * Custom window title bar with the current chat, panel toggles and window buttons.
 */

import { isTauri } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import {
  MinusIcon,
  MoonIcon,
  PanelRightIcon,
  SquareIcon,
  SunIcon,
  XIcon,
} from "lucide-react"

import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar"
import { baseName } from "@/lib/format"
import { isMac } from "@/lib/platform"
import { useApp } from "@/lib/store"
import { cn } from "@/lib/utils"

export function TitleBar() {
  const chat = useApp((state) =>
    state.chats.find(({ id }) => id === state.activeChatId)
  )
  const draftProject = useApp((state) => state.draftProject)
  const panelOpen = useApp((state) => state.panelOpen)
  const { open, isMobile } = useSidebar()
  const { theme, setTheme } = useTheme()
  const folder = chat?.project ?? chat?.cwd ?? draftProject

  return (
    <header
      data-tauri-drag-region
      className={cn(
        "flex h-10 shrink-0 items-center gap-1 pr-2 pl-2",
        isMac && (!open || isMobile) && "pl-20"
      )}
    >
      <SidebarTrigger aria-label="Toggle sidebar" />
      <div className="pointer-events-none flex min-w-0 flex-1 gap-2 px-1 text-xs">
        {folder && (
          <>
            <span className="shrink-0 text-muted-foreground">
              {baseName(folder)}
            </span>
            <span className="text-muted-foreground">/</span>
          </>
        )}
        <span className="truncate font-medium">
          {chat?.title ?? "New chat"}
        </span>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Switch theme"
        onClick={() => setTheme(theme === "light" ? "dark" : "light")}
      >
        {theme === "light" ? <MoonIcon /> : <SunIcon />}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Toggle overview"
        aria-pressed={panelOpen}
        onClick={() => useApp.setState({ panelOpen: !panelOpen })}
      >
        <PanelRightIcon />
      </Button>
      {isTauri() && !isMac && <WindowButtons />}
    </header>
  )
}

function WindowButtons() {
  const window = getCurrentWindow()
  return (
    <div className="ml-2 flex gap-1">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Minimize"
        onClick={() => void window.minimize()}
      >
        <MinusIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Maximize"
        onClick={() => void window.toggleMaximize()}
      >
        <SquareIcon className="size-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Close"
        onClick={() => void window.close()}
      >
        <XIcon />
      </Button>
    </div>
  )
}
