/**
 * Code mode: file tree on the left, editor and terminal in the middle, AI chat on the right.
 */

import { useEffect, useRef } from "react"
import {
  FilesIcon,
  FolderPlusIcon,
  GitBranchIcon,
  SquareTerminalIcon,
  XIcon,
} from "lucide-react"

import { AiTracker, useAiTracker } from "@/components/editor/ai-tracker"
import { AssistantSidebar } from "@/components/editor/assistant-sidebar"
import { useWatchedFiles } from "@/components/editor/code-editor"
import { Explorer } from "@/components/editor/explorer"
import { GitPanel } from "@/components/editor/git-panel"
import { ModelBox } from "@/components/editor/model-box"
import { PaneGrid } from "@/components/editor/pane-grid"
import { QuickOpen } from "@/components/editor/quick-open"
import { TerminalPanel } from "@/components/panel/terminal-panel"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { Kbd } from "@/components/ui/kbd"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { layoutOf, setLayout, useEditor } from "@/lib/editor"
import { isMac } from "@/lib/platform"
import {
  allPaths,
  focusedPane,
  isSplit,
  NO_LAYOUT,
  splitPane,
} from "@/lib/split"
import { currentFolder, isRunning, useApp } from "@/lib/store"
import type { EditorLayout } from "@/lib/types"
import { cn } from "@/lib/utils"

export function CodeMode() {
  const root = useApp(currentFolder)
  const isShown = useApp(
    (state) => state.editorLayout.showExplorer && currentFolder(state) !== null
  )
  return (
    <div
      className={cn("flex min-h-0 min-w-0 flex-1 gap-2", !isShown && "pl-2")}
    >
      {root ? <Workbench key={root} root={root} /> : <NoFolder />}
      <RightSide />
    </div>
  )
}

function NoFolder() {
  const addProject = useApp((state) => state.addProject)
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyTitle>Open a folder to start coding</EmptyTitle>
        <EmptyDescription>Its files show up on the left.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" onClick={() => void addProject()}>
          <FolderPlusIcon data-icon="inline-start" />
          Open folder
        </Button>
      </EmptyContent>
    </Empty>
  )
}

function Workbench({ root }: { root: string }) {
  const layout = useApp((state) => state.editorLayout)
  const update = useApp((state) => state.updateLayout)
  const files = useApp((state) => state.openFiles[root] ?? NO_LAYOUT)
  const paths = allPaths(files)
  const { active } = focusedPane(files)
  const hasPanes = isSplit(files.root)
  const running = useApp((state) => isRunning(state, state.activeChatId))
  useWatchedFiles(root, paths)
  useAiTracker(root)

  useEffect(() => {
    if (!running) useEditor.getState().refresh()
  }, [running])

  useEffect(() => {
    const refresh = () => useEditor.getState().refresh()
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      const key = event.key.toLowerCase()
      const { editorLayout, updateLayout } = useApp.getState()
      if (event.altKey) {
        if (event.code !== "KeyB") return
        updateLayout({ showChat: !editorLayout.showChat })
        event.preventDefault()
        event.stopPropagation()
        return
      }
      if (key === "p" && !event.shiftKey) {
        useEditor.setState({ quickOpen: true })
      } else if (key === "b" && !event.shiftKey) {
        updateLayout({ showExplorer: !editorLayout.showExplorer })
      } else if (key === "j" && !event.shiftKey) {
        updateLayout({ showTerminal: !editorLayout.showTerminal })
      } else if (event.code === "Backslash" || key === "\\") {
        const layout = layoutOf(root)
        const pane = focusedPane(layout)
        if (!pane.active) return
        const id = crypto.randomUUID()
        setLayout(
          root,
          splitPane(layout, pane.active, null, pane.id, "right", id)
        )
      } else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener("focus", refresh)
    window.addEventListener("keydown", onKeyDown, true)
    return () => {
      window.removeEventListener("focus", refresh)
      window.removeEventListener("keydown", onKeyDown, true)
    }
  }, [root])

  return (
    <>
      {layout.showExplorer && (
        <aside
          aria-label="Explorer"
          data-slot="side-panel"
          style={{ width: layout.explorer }}
          className="relative flex shrink-0 flex-col gap-2 pl-2"
        >
          <Tabs
            value={layout.left}
            onValueChange={(left: EditorLayout["left"]) => update({ left })}
            className="min-h-0 flex-1 gap-0"
          >
            <div className="shrink-0 pb-1">
              <TabsList className="w-full">
                <TabsTrigger value="files">
                  <FilesIcon />
                  Files
                </TabsTrigger>
                <TabsTrigger value="git">
                  <GitBranchIcon />
                  Git
                </TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="files" keepMounted className="min-h-0">
              <Explorer root={root} active={active} />
            </TabsContent>
            <TabsContent value="git" className="min-h-0">
              <GitPanel root={root} />
            </TabsContent>
          </Tabs>
          <AiTracker />
          <ModelBox />
          <Handle side="right" name="explorer" min={160} max={520} />
        </aside>
      )}
      <section
        aria-label="Editor"
        data-slot={hasPanes ? undefined : "surface"}
        className={cn("flex min-w-0 flex-1 flex-col", hasPanes && "gap-2")}
      >
        <PaneGrid root={root} layout={files} empty={<Welcome />} />
        <div
          data-slot={hasPanes ? "surface" : undefined}
          data-plain
          className={cn("shrink-0", hasPanes && layout.showTerminal && "pt-2")}
        >
          {layout.showTerminal && (
            <div
              data-slot="side-panel"
              style={{ height: layout.terminal }}
              className="relative mx-2 shrink-0 rounded-2xl bg-sidebar"
            >
              <Handle side="top" name="terminal" min={120} max={700} />
              <TerminalPanel
                folder={root}
                actions={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Hide terminals"
                    onClick={() => update({ showTerminal: false })}
                  >
                    <XIcon />
                  </Button>
                }
              />
            </div>
          )}
          <StatusBar path={active} />
        </div>
      </section>
      <QuickOpen root={root} />
    </>
  )
}

function Welcome() {
  const modifier = isMac ? "⌘" : "Ctrl"
  const hints: [string, string[]][] = [
    ["Open a file", [modifier, "P"]],
    ["Show or hide the terminal", [modifier, "J"]],
    ["Show or hide the files", [modifier, "B"]],
    ["Show or hide the AI chat", [modifier, "Alt", "B"]],
    ["Split the editor", [modifier, "\\"]],
    ["Add the selected code to the chat", [modifier, "L"]],
  ]
  return (
    <div className="grid min-h-0 flex-1 place-content-center gap-3 p-6 text-sm text-muted-foreground">
      {hints.map(([label, keys]) => (
        <div key={label} className="flex items-center justify-between gap-8">
          {label}
          <span className="flex gap-1">
            {keys.map((key) => (
              <Kbd key={key}>{key}</Kbd>
            ))}
          </span>
        </div>
      ))}
    </div>
  )
}

function StatusBar({ path }: { path: string | null }) {
  const branch = useApp(
    (state) =>
      state.projectInfo[currentFolder(state) ?? ""]?.branches.current ?? null
  )
  const cursor = useEditor((state) => state.cursor)
  const language = useEditor((state) => state.language)
  const file = useEditor((state) => (path ? state.files[path] : undefined))
  const isWriting = useEditor(
    (state) => path !== null && state.writer?.path === path
  )
  const isShown = useApp((state) => state.editorLayout.showTerminal)
  const update = useApp((state) => state.updateLayout)
  return (
    <footer className="flex h-10 shrink-0 items-center gap-3 pr-5 pl-2 text-xs text-muted-foreground">
      <button
        type="button"
        aria-pressed={isShown}
        className="flex h-6 items-center gap-1.5 rounded-md px-2.5 outline-none hover:bg-(--fill-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-(--selected) aria-pressed:text-foreground"
        onClick={() => update({ showTerminal: !isShown })}
      >
        <SquareTerminalIcon className="size-3.5" />
        Terminal
      </button>
      {branch && <span className="truncate">{branch}</span>}
      <span className="flex-1" />
      {path && file && (
        <>
          <span>
            {isWriting
              ? "AI is writing"
              : file.isReadOnly
                ? "Read only"
                : file.isDirty
                  ? "Unsaved"
                  : "Saved"}
          </span>
          {cursor && (
            <span className="tabular-nums">
              Line {cursor.line}, column {cursor.column}
              {cursor.selected > 0 && ` (${cursor.selected} selected)`}
            </span>
          )}
          <span>{language}</span>
        </>
      )}
    </footer>
  )
}

function RightSide() {
  const width = useApp((state) => state.editorLayout.chat)
  const isShown = useApp((state) => state.editorLayout.showChat)
  return (
    <aside
      aria-label="AI chat"
      style={{ width }}
      hidden={!isShown}
      className={cn("relative max-w-[60%] shrink-0", !isShown && "hidden")}
    >
      <Handle side="left" name="chat" min={320} max={1100} />
      <div data-slot="surface" className="h-full">
        <AssistantSidebar />
      </div>
    </aside>
  )
}

function Handle({
  side,
  name,
  min,
  max,
}: {
  side: "left" | "right" | "top"
  name: keyof Pick<EditorLayout, "explorer" | "chat" | "terminal">
  min: number
  max: number
}) {
  const start = useRef<{ position: number; size: number } | null>(null)
  const size = useApp((state) => state.editorLayout[name])
  const update = useApp((state) => state.updateLayout)
  const isVertical = side === "top"
  const direction = side === "right" ? 1 : -1
  const resize = (next: number) =>
    update({ [name]: Math.round(Math.min(max, Math.max(min, next))) })
  return (
    <div
      role="separator"
      aria-label={`Resize ${name}`}
      aria-orientation={isVertical ? "horizontal" : "vertical"}
      aria-valuenow={size}
      tabIndex={0}
      className={cn(
        "absolute z-20 outline-none hover:bg-ring/30 focus-visible:bg-ring/50",
        side === "left" && "inset-y-0 -left-2 w-2 cursor-col-resize",
        side === "right" && "inset-y-0 -right-2 w-2 cursor-col-resize",
        side === "top" && "inset-x-0 -top-1 h-2 cursor-row-resize"
      )}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = {
          position: isVertical ? event.clientY : event.clientX,
          size,
        }
      }}
      onPointerMove={(event) => {
        if (!start.current) return
        const position = isVertical ? event.clientY : event.clientX
        const moved = (position - start.current.position) * direction
        resize(start.current.size + moved)
      }}
      onLostPointerCapture={() => {
        start.current = null
      }}
      onKeyDown={(event) => {
        const step = {
          ArrowLeft: isVertical ? 0 : -24 * direction,
          ArrowRight: isVertical ? 0 : 24 * direction,
          ArrowUp: isVertical ? 24 : 0,
          ArrowDown: isVertical ? -24 : 0,
        }[event.key]
        if (step) resize(size + step)
      }}
    />
  )
}
