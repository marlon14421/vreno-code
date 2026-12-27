/**
 * File tree of the code mode. Files can be created, renamed, deleted and added to the chat.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import {
  ChevronRightIcon,
  FilePlusIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  RefreshCwIcon,
} from "lucide-react"

import { iconForFile, LanguageIcon } from "@/components/chat/language-icon"
import { closeModel, moveModels } from "@/components/editor/monaco"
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
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { backend } from "@/lib/api"
import {
  joinPath,
  layoutOf,
  openInEditor,
  parentOf,
  setLayout,
  useEditor,
} from "@/lib/editor"
import { baseName, isRemote, relativePath } from "@/lib/format"
import { allPaths, closeTab, renamePaths } from "@/lib/split"
import { useApp } from "@/lib/store"
import type { FolderEntry } from "@/lib/types"
import { cn } from "@/lib/utils"

type Edit =
  | { kind: "file" | "folder"; parent: string }
  | { kind: "rename"; path: string }
  | null

interface Tree {
  root: string
  active: string | null
  expanded: Set<string>
  edit: Edit
  toggle(path: string): void
  setEdit(edit: Edit): void
  setDeleting(entry: FolderEntry): void
}

function report(title: string, error: unknown) {
  toast.add({ type: "error", title, description: String(error) })
}

export function Explorer({
  root,
  active,
}: {
  root: string
  active: string | null
}) {
  const refresh = useEditor((state) => state.refresh)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [edit, setEdit] = useState<Edit>(null)
  const [deleting, setDeleting] = useState<FolderEntry | null>(null)

  const toggle = (path: string) =>
    setExpanded((known) => {
      const next = new Set(known)
      if (!next.delete(path)) next.add(path)
      return next
    })

  const startNew = (kind: "file" | "folder", parent = root) => {
    if (parent !== root) setExpanded((known) => new Set(known).add(parent))
    setEdit({ kind, parent })
  }

  const remove = async (entry: FolderEntry) => {
    setDeleting(null)
    try {
      await backend.deleteEntry(root, entry.path)
      const gone = allPaths(layoutOf(root)).filter(
        (path) =>
          path === entry.path ||
          (path.startsWith(entry.path) &&
            /^[\\/]/.test(path.slice(entry.path.length)))
      )
      for (const path of gone) {
        setLayout(root, closeTab(layoutOf(root), path))
        closeModel(path)
      }
    } catch (error) {
      report(`${entry.name} could not be deleted`, error)
    }
    refresh()
  }

  const tree: Tree = {
    root,
    active,
    expanded,
    edit,
    toggle,
    setEdit: (next) =>
      next && next.kind !== "rename"
        ? startNew(next.kind, next.parent)
        : setEdit(next),
    setDeleting,
  }

  return (
    <div className="flex h-full flex-col text-sm">
      <div className="flex h-9 shrink-0 items-center gap-0.5 pl-2">
        <span className="flex-1 truncate text-xs font-medium" title={root}>
          {baseName(root)}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="New file"
          title="New file"
          onClick={() => startNew("file")}
        >
          <FilePlusIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="New folder"
          title="New folder"
          onClick={() => startNew("folder")}
        >
          <FolderPlusIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Refresh files"
          title="Refresh"
          onClick={refresh}
        >
          <RefreshCwIcon />
        </Button>
      </div>
      <div
        role="tree"
        aria-label="Files"
        className="min-h-0 flex-1 overflow-y-auto pb-4"
      >
        <Folder path={root} depth={0} tree={tree} />
      </div>
      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {isRemote(root)
                ? "It is on another computer and is deleted for good."
                : "It is moved to the trash of your computer."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => deleting && void remove(deleting)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

const indent = (depth: number) => ({
  paddingLeft: `${depth * 0.75 + 0.375}rem`,
})

function Folder({
  path,
  depth,
  tree,
}: {
  path: string
  depth: number
  tree: Tree
}) {
  const { root, edit } = tree
  const revision = useEditor((state) => state.revision)
  const [entries, setEntries] = useState<FolderEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void revision
    let isCurrent = true
    backend.listFolder(root, path).then(
      (found) => {
        if (!isCurrent) return
        setEntries(found)
        setError(null)
      },
      (reason) => isCurrent && setError(String(reason))
    )
    return () => {
      isCurrent = false
    }
  }, [root, path, revision])

  if (error) {
    return (
      <p
        style={indent(depth)}
        className="py-1 text-xs wrap-anywhere text-muted-foreground"
      >
        {error}
      </p>
    )
  }
  if (!entries) return <Spinner className="m-2 size-3" />
  const isNew = edit && edit.kind !== "rename" && edit.parent === path
  return (
    <>
      {isNew && (
        <NameInput
          key={edit.kind}
          depth={depth}
          tree={tree}
          kind={edit.kind}
          parent={path}
        />
      )}
      {entries.map((entry) => (
        <Entry key={entry.path} entry={entry} depth={depth} tree={tree} />
      ))}
    </>
  )
}

function Entry({
  entry,
  depth,
  tree,
}: {
  entry: FolderEntry
  depth: number
  tree: Tree
}) {
  const { root, active, expanded, edit, toggle, setEdit, setDeleting } = tree
  const { path, name, isFolder } = entry
  const isOpen = expanded.has(path)
  const isDirty = useEditor((state) => state.files[path]?.isDirty ?? false)
  const parent = isFolder ? path : parentOf(path)

  if (edit?.kind === "rename" && edit.path === path) {
    return (
      <>
        <NameInput
          depth={depth}
          tree={tree}
          kind="rename"
          parent={parentOf(path)}
          entry={entry}
        />
        {isOpen && <Folder path={path} depth={depth + 1} tree={tree} />}
      </>
    )
  }

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger
          render={
            <button
              type="button"
              role="treeitem"
              aria-expanded={isFolder ? isOpen : undefined}
              aria-selected={path === active}
              title={path}
              style={indent(depth)}
              className={cn(
                "flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                path === active && "bg-sidebar-accent font-medium"
              )}
              onPointerDown={(event) => {
                if (!isFolder) startDrag(event, root, path, null)
              }}
              onClick={() => {
                if (isFolder) toggle(path)
                else if (!wasDragged()) openInEditor(path)
              }}
              onKeyDown={(event) => {
                if (event.key === "F2") setEdit({ kind: "rename", path })
                if (event.key === "Delete") setDeleting(entry)
              }}
            />
          }
        >
          {isFolder ? (
            <>
              <ChevronRightIcon
                className={cn(
                  "size-3 shrink-0 transition-transform",
                  isOpen && "rotate-90"
                )}
              />
              {isOpen ? (
                <FolderOpenIcon className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
              )}
            </>
          ) : (
            <>
              <span className="w-3 shrink-0" />
              <LanguageIcon icon={iconForFile(name)} />
            </>
          )}
          <span className="truncate">{name}</span>
          {isDirty && (
            <span
              aria-label="Unsaved"
              className="ml-auto size-1.5 shrink-0 rounded-full bg-primary"
            />
          )}
        </ContextMenuTrigger>
        <ContextMenuContent className="w-52">
          <ContextMenuGroup>
            <ContextMenuItem onClick={() => setEdit({ kind: "file", parent })}>
              New file
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() => setEdit({ kind: "folder", parent })}
            >
              New folder
            </ContextMenuItem>
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            <ContextMenuItem
              onClick={() =>
                useApp
                  .getState()
                  .addToPrompt(
                    `@${relativePath(path, root)}${isFolder ? "/" : ""} `
                  )
              }
            >
              Add to AI chat
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() =>
                void navigator.clipboard.writeText(relativePath(path, root))
              }
            >
              Copy path
            </ContextMenuItem>
            {!isRemote(root) && (
              <ContextMenuItem onClick={() => void backend.reveal(path)}>
                Show in file manager
              </ContextMenuItem>
            )}
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuGroup>
            <ContextMenuItem onClick={() => setEdit({ kind: "rename", path })}>
              Rename
            </ContextMenuItem>
            <ContextMenuItem
              variant="destructive"
              onClick={() => setDeleting(entry)}
            >
              Delete
            </ContextMenuItem>
          </ContextMenuGroup>
        </ContextMenuContent>
      </ContextMenu>
      {isOpen && <Folder path={path} depth={depth + 1} tree={tree} />}
    </>
  )
}

function NameInput({
  depth,
  tree,
  kind,
  parent,
  entry,
}: {
  depth: number
  tree: Tree
  kind: "file" | "folder" | "rename"
  parent: string
  entry?: FolderEntry
}) {
  const { root, setEdit } = tree
  const refresh = useEditor((state) => state.refresh)
  const isDone = useRef(false)

  const finish = async (value: string) => {
    if (isDone.current) return
    isDone.current = true
    setEdit(null)
    const name = value.trim()
    if (!name || name === entry?.name) return
    if (/[\\/]/.test(name)) {
      report("That name is not possible", "Names cannot contain slashes.")
      return
    }
    const path = joinPath(parent, name)
    try {
      if (entry) {
        await backend.renameEntry(root, entry.path, path)
        moveModels(entry.path, path)
        setLayout(root, renamePaths(layoutOf(root), entry.path, path))
      } else {
        await backend.createEntry(root, path, kind === "folder")
        if (kind === "file") openInEditor(path)
      }
    } catch (error) {
      report(`${name} could not be saved`, error)
    }
    refresh()
  }

  const focus = useCallback(
    (input: HTMLInputElement | null) => {
      if (!input) return
      requestAnimationFrame(() => {
        input.focus()
        const dot = entry?.isFolder ? -1 : input.value.lastIndexOf(".")
        input.setSelectionRange(0, dot > 0 ? dot : input.value.length)
      })
    },
    [entry?.isFolder]
  )

  return (
    <div style={indent(depth)} className="flex h-7 items-center pr-1">
      <Input
        ref={focus}
        defaultValue={entry?.name ?? ""}
        spellCheck={false}
        aria-label={
          kind === "folder"
            ? "Name of the new folder"
            : kind === "file"
              ? "Name of the new file"
              : "New name"
        }
        className="h-6 rounded-md px-1.5 text-sm"
        onBlur={(event) => void finish(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === "Enter") void finish(event.currentTarget.value)
          if (event.key === "Escape") {
            isDone.current = true
            setEdit(null)
          }
        }}
      />
    </div>
  )
}
