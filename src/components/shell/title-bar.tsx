/**
 * Custom window title bar with the current chat, panel toggles and window buttons.
 */

import { isTauri } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import {
  CodeIcon,
  GiftIcon,
  MessageCircleIcon,
  MinusIcon,
  MoonIcon,
  PanelLeftIcon,
  PanelRightIcon,
  SquareIcon,
  SunIcon,
  XIcon,
} from "lucide-react"

import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { baseName } from "@/lib/format"
import { isMac } from "@/lib/platform"
import { useApp } from "@/lib/store"
import { cn } from "@/lib/utils"

const MODE_BUTTON =
  "h-6 rounded-full px-2.5 text-xs text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground"

export function TitleBar() {
  const chat = useApp((state) =>
    state.chats.find(({ id }) => id === state.activeChatId)
  )
  const draftProject = useApp((state) => state.draftProject)
  const mode = useApp((state) => state.mode)
  const setMode = useApp((state) => state.setMode)
  const layout = useApp((state) => state.editorLayout)
  const updateLayout = useApp((state) => state.updateLayout)
  const isCoding = mode === "code"
  const panelOpen = useApp((state) => state.panelOpen)
  const isAsking = useApp(
    (state) => (state.permissions[state.activeChatId ?? ""]?.length ?? 0) > 0
  )
  const { open, isMobile } = useSidebar()
  const { theme, setTheme } = useTheme()
  const folder = chat?.project ?? chat?.cwd ?? draftProject

  return (
    <header
      data-tauri-drag-region
      className={cn(
        "flex h-10 shrink-0 items-center gap-1 pr-2 pl-2",
        isMac && (!open || isMobile || isCoding) && "pl-20"
      )}
    >
      {isCoding ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Toggle files"
          aria-keyshortcuts="Control+B"
          aria-pressed={layout.showExplorer}
          onClick={() => updateLayout({ showExplorer: !layout.showExplorer })}
        >
          <PanelLeftIcon />
        </Button>
      ) : (
        <SidebarTrigger aria-label="Toggle sidebar" />
      )}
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
        size="sm"
        className="mr-1 text-muted-foreground"
        onClick={() => useApp.setState({ newsOpen: true })}
      >
        <GiftIcon data-icon="inline-start" />
        What&apos;s new?
      </Button>
      <ToggleGroup
        size="sm"
        spacing={0.5}
        aria-label="Mode"
        className="mr-1 rounded-[13px]! bg-muted p-[3px]"
        value={[mode]}
        onValueChange={([next]) => next && setMode(next as typeof mode)}
      >
        <ToggleGroupItem value="chat" className={MODE_BUTTON}>
          <MessageCircleIcon />
          Chat
        </ToggleGroupItem>
        <ToggleGroupItem value="code" className={MODE_BUTTON}>
          <CodeIcon />
          Code
        </ToggleGroupItem>
      </ToggleGroup>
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
        aria-label={isCoding ? "Toggle AI chat" : "Toggle overview"}
        aria-keyshortcuts={isCoding ? "Control+Alt+B" : undefined}
        aria-pressed={isCoding ? layout.showChat : panelOpen}
        className="relative"
        onClick={() =>
          isCoding
            ? updateLayout({ showChat: !layout.showChat })
            : useApp.setState({ panelOpen: !panelOpen })
        }
      >
        <PanelRightIcon />
        {isCoding && !layout.showChat && isAsking && (
          <span
            role="status"
            aria-label="The AI has a question"
            className="absolute top-0.5 right-0.5 size-2 rounded-full bg-primary"
          />
        )}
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
