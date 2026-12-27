/**
 * Tabs of one pane. They can be dragged to other places. Closing a file with unsaved changes
 * asks first.
 */

import { useState } from "react"
import { XIcon } from "lucide-react"

import { iconForFile, LanguageIcon } from "@/components/chat/language-icon"
import { reportSave } from "@/components/editor/code-editor"
import { closeModel } from "@/components/editor/monaco"
import { startDrag, wasDragged } from "@/components/editor/tab-drag"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import { layoutOf, setLayout, useEditor } from "@/lib/editor"
import { baseName, relativePath } from "@/lib/format"
import { allPaths, closeTab, type Edge, openTab, splitPane } from "@/lib/split"
import type { FilePane } from "@/lib/types"
import { cn } from "@/lib/utils"

const SPLITS: [Edge, string][] = [
  ["right", "Split right"],
  ["bottom", "Split down"],
  ["left", "Split left"],
  ["top", "Split up"],
]

export function EditorTabs({
  root,
  pane,
  isFocused,
}: {
  root: string
  pane: FilePane
  isFocused: boolean
}) {
  const { id, paths, active } = pane
  const files = useEditor((state) => state.files)
  const [asking, setAsking] = useState<string | null>(null)

  const close = (path: string) => {
    const next = closeTab(layoutOf(root), path, id)
    setLayout(root, next)
    if (!allPaths(next).includes(path)) closeModel(path)
  }

  const tryClose = (path: string) => {
    const isLast = !allPaths(closeTab(layoutOf(root), path, id)).includes(path)
    if (files[path]?.isDirty && isLast) setAsking(path)
    else close(path)
  }

  const split = (path: string, edge: Edge) =>
    setLayout(
      root,
      splitPane(layoutOf(root), path, null, id, edge, crypto.randomUUID())
    )

  return (
    <>
      <div
        role="tablist"
        aria-label="Open files"
        className="flex shrink-0 [scrollbar-width:none] items-center gap-1 overflow-x-auto overflow-y-hidden p-2"
        onWheel={(event) => {
          event.currentTarget.scrollLeft += event.deltaY
        }}
        onKeyDown={(event) => {
          if (event.key === "Delete" && active) tryClose(active)
        }}
      >
        {paths.map((path) => {
          const isDirty = files[path]?.isDirty ?? false
          const isActive = path === active
          return (
            <ContextMenu key={path}>
              <ContextMenuTrigger
                render={
                  <div
                    data-tab={path}
                    ref={(tab) => {
                      if (isActive) tab?.scrollIntoView({ block: "nearest" })
                    }}
                    className={cn(
                      "group/tab relative flex h-8 shrink-0 items-center rounded-lg pr-1.5 text-sm",
                      isActive
                        ? cn(
                            "font-medium",
                            isFocused ? "bg-(--selected)" : "bg-(--fill)"
                          )
                        : "text-muted-foreground hover:bg-(--fill) hover:text-foreground"
                    )}
                    onAuxClick={(event) => event.button === 1 && tryClose(path)}
                  />
                }
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  title={relativePath(path, root)}
                  className="flex h-full items-center gap-1.5 rounded-lg pr-1 pl-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  onPointerDown={(event) => startDrag(event, root, path, id)}
                  onClick={() => {
                    if (!wasDragged())
                      setLayout(root, openTab(layoutOf(root), path, id))
                  }}
                >
                  <LanguageIcon icon={iconForFile(baseName(path))} />
                  {baseName(path)}
                </button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Close ${baseName(path)}`}
                  className="group/close size-5"
                  onClick={() => tryClose(path)}
                >
                  {isDirty && (
                    <span
                      aria-label="Unsaved"
                      className="size-2 rounded-full bg-foreground group-hover/close:hidden"
                    />
                  )}
                  <XIcon
                    className={cn(
                      "size-3.5",
                      isDirty
                        ? "hidden group-hover/close:block"
                        : !isActive && "opacity-0 group-hover/tab:opacity-100"
                    )}
                  />
                </Button>
              </ContextMenuTrigger>
              <ContextMenuContent className="w-44">
                <ContextMenuGroup>
                  {SPLITS.map(([edge, label]) => (
                    <ContextMenuItem
                      key={edge}
                      onClick={() => split(path, edge)}
                    >
                      {label}
                    </ContextMenuItem>
                  ))}
                </ContextMenuGroup>
                <ContextMenuSeparator />
                <ContextMenuGroup>
                  <ContextMenuItem onClick={() => tryClose(path)}>
                    Close
                  </ContextMenuItem>
                </ContextMenuGroup>
              </ContextMenuContent>
            </ContextMenu>
          )
        })}
      </div>
      <AlertDialog
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Save {asking && baseName(asking)}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Your changes are lost if you do not save them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="outline"
              onClick={() => {
                if (asking) close(asking)
                setAsking(null)
              }}
            >
              Do not save
            </Button>
            <AlertDialogAction
              onClick={() => {
                const path = asking
                setAsking(null)
                if (!path) return
                void reportSave(path).then((isSaved) => isSaved && close(path))
              }}
            >
              Save
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
