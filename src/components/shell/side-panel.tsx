/**
 * Resizable right panel with the overview, changed files, project files, a terminal and a
 * web browser.
 */

import { useMemo, useRef } from "react"
import {
  type LucideIcon,
  AppWindowIcon,
  FilePenIcon,
  FolderIcon,
  LayoutGridIcon,
  SquareTerminalIcon,
} from "lucide-react"

import { FileRow } from "@/components/chat/activity"
import { BrowserPanel } from "@/components/panel/browser-panel"
import { FilesPanel } from "@/components/panel/files-panel"
import { TerminalPanel } from "@/components/panel/terminal-panel"
import { OverviewPanel } from "@/components/shell/overview-panel"
import { Badge } from "@/components/ui/badge"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { isRunning, type PanelTab, useApp } from "@/lib/store"
import { changedFiles } from "@/lib/transcript"
import type { Message } from "@/lib/types"

const NO_MESSAGES: Message[] = []

const TABS: { id: PanelTab; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutGridIcon },
  { id: "changes", label: "Changes", icon: FilePenIcon },
  { id: "files", label: "Files", icon: FolderIcon },
  { id: "terminal", label: "Terminal", icon: SquareTerminalIcon },
  { id: "browser", label: "Browser", icon: AppWindowIcon },
]

export function SidePanel() {
  const chat = useApp((state) =>
    state.chats.find(({ id }) => id === state.activeChatId)
  )
  const draftProject = useApp((state) => state.draftProject)
  const messages = useApp(
    (state) => state.messages[state.activeChatId ?? ""] ?? NO_MESSAGES
  )
  const running = useApp((state) => isRunning(state, state.activeChatId))
  const tab = useApp((state) => state.panelTab)
  const width = useApp((state) => state.panelWidth)
  const showPanel = useApp((state) => state.showPanel)
  const files = useMemo(() => changedFiles(messages), [messages])
  const folder = chat?.cwd ?? draftProject

  return (
    <aside
      aria-label="Side panel"
      style={{ width }}
      data-slot="side-panel"
      className="relative hidden max-w-[calc(100%-24rem)] shrink-0 lg:block"
    >
      <ResizeHandle />
      <Tabs
        value={tab}
        onValueChange={(next: PanelTab) => showPanel(next)}
        className="h-full gap-0"
      >
        <div className="pb-2">
          <TabsList className="w-full">
            {TABS.map(({ id, label, icon: Icon }) => (
              <TabsTrigger
                key={id}
                value={id}
                aria-label={label}
                title={label}
                className="data-active:grow-3"
              >
                <Icon />
                {id === tab && <span>{label}</span>}
                {id === "changes" && files.length > 0 && (
                  <Badge variant="secondary" className="px-1.5">
                    {files.length}
                  </Badge>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="overview" className="min-h-0">
          <OverviewPanel files={files} folder={folder} />
        </TabsContent>
        <TabsContent value="changes" className="min-h-0">
          <ScrollArea className="h-full">
            {files.length === 0 ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">
                Files the agent changes in this chat show up here.
              </p>
            ) : (
              <div
                data-surface="card"
                className="flex flex-col overflow-hidden py-1"
              >
                {files.map((file) => (
                  <FileRow key={file.path} file={file} cwd={folder ?? ""} />
                ))}
              </div>
            )}
          </ScrollArea>
        </TabsContent>
        <TabsContent value="files" className="min-h-0">
          <FilesPanel
            key={folder}
            folder={folder}
            revision={running ? -1 : messages.length}
          />
        </TabsContent>
        <TabsContent value="terminal" className="min-h-0">
          <TerminalPanel key={folder} folder={folder} />
        </TabsContent>
        <TabsContent value="browser" className="min-h-0">
          <BrowserPanel />
        </TabsContent>
      </Tabs>
    </aside>
  )
}

function ResizeHandle() {
  const start = useRef<{ x: number; width: number } | null>(null)
  const width = useApp((state) => state.panelWidth)
  const resize = useApp((state) => state.resizePanel)
  return (
    <div
      role="separator"
      aria-label="Resize panel"
      aria-orientation="vertical"
      aria-valuenow={width}
      tabIndex={0}
      className="absolute inset-y-0 -left-2 z-10 w-2 cursor-col-resize outline-none hover:bg-ring/30 focus-visible:bg-ring/50"
      onPointerDown={(event) => {
        const panel = event.currentTarget.parentElement
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = {
          x: event.clientX,
          width: panel?.offsetWidth ?? width,
        }
      }}
      onPointerMove={(event) => {
        if (start.current) {
          resize(start.current.width + start.current.x - event.clientX)
        }
      }}
      onLostPointerCapture={() => {
        start.current = null
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft") resize(width + 24)
        if (event.key === "ArrowRight") resize(width - 24)
      }}
    />
  )
}
