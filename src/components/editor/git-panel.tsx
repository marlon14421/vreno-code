/**
 * Source control of the code mode: changed files, commit, push and pull.
 */

import { useCallback, useEffect, useState } from "react"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  GitBranchIcon,
  MinusIcon,
  PlusIcon,
  RefreshCwIcon,
  Undo2Icon,
} from "lucide-react"

import { iconForFile, LanguageIcon } from "@/components/chat/language-icon"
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
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { backend } from "@/lib/api"
import { fullPath, openInEditor, unsavedFiles, useEditor } from "@/lib/editor"
import { baseName, splitPath } from "@/lib/format"
import { useApp } from "@/lib/store"
import type { GitAction, GitChange, GitStatus } from "@/lib/types"
import { cn } from "@/lib/utils"

const KINDS: Record<
  GitChange["kind"],
  { letter: string; label: string; className: string }
> = {
  new: { letter: "N", label: "New", className: "text-success" },
  changed: { letter: "C", label: "Changed", className: "text-primary" },
  deleted: { letter: "D", label: "Deleted", className: "text-destructive" },
  renamed: { letter: "R", label: "Renamed", className: "text-primary" },
  conflict: { letter: "!", label: "Conflict", className: "text-destructive" },
}

const drafts = new Map<string, string>()

export function GitPanel({ root }: { root: string }) {
  const revision = useEditor((state) => state.revision)
  const files = useEditor((state) => state.files)
  const refreshTree = useEditor((state) => state.refresh)
  const refreshProject = useApp((state) => state.refreshProject)
  const [status, setStatus] = useState<GitStatus | null | undefined>()
  const [message, setMessage] = useState(() => drafts.get(root) ?? "")
  const [busy, setBusy] = useState<string | null>(null)
  const [discarding, setDiscarding] = useState<GitChange | null>(null)
  const dirtyKey = Object.keys(files)
    .filter((path) => files[path].isDirty)
    .join("\n")

  const load = useCallback(async () => {
    setStatus(await backend.gitStatus(root).catch(() => null))
  }, [root])

  useEffect(() => {
    void revision
    void dirtyKey
    let isCurrent = true
    backend.gitStatus(root).then(
      (found) => isCurrent && setStatus(found),
      () => isCurrent && setStatus(null)
    )
    return () => {
      isCurrent = false
    }
  }, [root, revision, dirtyKey])

  const run = async (name: string, work: () => Promise<unknown>) => {
    setBusy(name)
    try {
      await work()
      return true
    } catch (error) {
      toast.add({
        type: "error",
        title: "Git reported a problem",
        description: String(error),
      })
      return false
    } finally {
      await load()
      setBusy(null)
    }
  }

  const act = (action: GitAction, changes: GitChange[] = []) =>
    run(action, () =>
      backend.gitAct(
        root,
        action,
        changes.map(({ path }) => path)
      )
    )

  const commit = async () => {
    if (unsavedFiles().length > 0) {
      toast.add({
        type: "info",
        title: "Some files are not saved",
        description: "Only saved changes are part of the commit.",
      })
    }
    const isDone = await run("commit", () => backend.gitCommit(root, message))
    if (!isDone) return
    drafts.delete(root)
    setMessage("")
    toast.add({ type: "success", title: "Committed" })
  }

  const synchronize = async (action: "push" | "pull") => {
    if (!(await act(action))) return
    toast.add({
      type: "success",
      title: action === "push" ? "Pushed" : "Up to date",
    })
    refreshTree()
    void refreshProject()
  }

  const discard = async (change: GitChange) => {
    setDiscarding(null)
    if (change.kind === "new") {
      await run("discard", () =>
        backend.deleteEntry(root, fullPath(root, change.path))
      )
    } else await act("discard", [change])
    refreshTree()
  }

  if (status === undefined) return <Spinner className="m-3" />
  if (status === null) {
    return (
      <p className="p-3 text-xs text-muted-foreground">
        This folder is not a Git repository.
      </p>
    )
  }

  const staged = status.files.filter((file) => file.staged)
  const open = status.files.filter((file) => !file.staged)
  return (
    <div className="flex h-full flex-col text-sm">
      <div className="flex h-9 shrink-0 items-center gap-0.5 pl-2 text-xs">
        <GitBranchIcon className="size-3.5 shrink-0" />
        <span className="ml-1 flex-1 truncate font-medium">
          {status.branch ?? "No branch"}
        </span>
        <Button
          variant="ghost"
          size="xs"
          aria-label="Pull"
          title="Pull changes from the server"
          disabled={busy !== null}
          onClick={() => void synchronize("pull")}
        >
          {busy === "pull" ? <Spinner /> : <ArrowDownIcon />}
          {status.behind > 0 && status.behind}
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label="Push"
          title="Push commits to the server"
          disabled={busy !== null}
          onClick={() => void synchronize("push")}
        >
          {busy === "push" ? <Spinner /> : <ArrowUpIcon />}
          {status.ahead > 0 && status.ahead}
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Refresh changes"
          title="Refresh"
          disabled={busy !== null}
          onClick={() => void load()}
        >
          <RefreshCwIcon />
        </Button>
      </div>
      <form
        className="flex shrink-0 flex-col gap-2 pb-2"
        onSubmit={(event) => {
          event.preventDefault()
          void commit()
        }}
      >
        <Textarea
          value={message}
          aria-label="Commit message"
          placeholder="Commit message"
          className="min-h-18 resize-none px-3 py-2.5 text-sm"
          onChange={(event) => {
            setMessage(event.target.value)
            drafts.set(root, event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey)) {
              return
            }
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }}
        />
        <Button
          type="submit"
          size="sm"
          disabled={
            busy !== null || !message.trim() || status.files.length === 0
          }
        >
          {busy === "commit" && <Spinner data-icon="inline-start" />}
          {staged.length > 0 ? `Commit ${staged.length} staged` : "Commit all"}
        </Button>
      </form>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {status.files.length === 0 && (
          <p className="px-2 py-1 text-xs text-muted-foreground">
            Nothing has changed since the last commit.
          </p>
        )}
        <Changes
          title="Staged"
          root={root}
          changes={staged}
          disabled={busy !== null}
          onMove={(changes) => void act("unstage", changes)}
        />
        <Changes
          title="Changes"
          root={root}
          changes={open}
          disabled={busy !== null}
          onMove={(changes) => void act("stage", changes)}
          onDiscard={setDiscarding}
        />
      </div>
      <AlertDialog
        open={discarding !== null}
        onOpenChange={(isOpen) => !isOpen && setDiscarding(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Discard changes in {discarding && baseName(discarding.path)}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {discarding?.kind === "new"
                ? "The file is new, so it is deleted."
                : "Your changes are lost for good."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => discarding && void discard(discarding)}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function Changes({
  title,
  root,
  changes,
  disabled,
  onMove,
  onDiscard,
}: {
  title: string
  root: string
  changes: GitChange[]
  disabled: boolean
  onMove: (changes: GitChange[]) => void
  onDiscard?: (change: GitChange) => void
}) {
  if (changes.length === 0) return null
  const moveLabel = onDiscard ? "Stage" : "Unstage"
  const MoveIcon = onDiscard ? PlusIcon : MinusIcon
  return (
    <section aria-label={title}>
      <div className="flex h-8 items-center pr-1 pl-2 text-xs text-muted-foreground">
        <span className="flex-1">
          {title} <span className="tabular-nums">{changes.length}</span>
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`${moveLabel} all`}
          title={`${moveLabel} all`}
          disabled={disabled}
          onClick={() => onMove(changes)}
        >
          <MoveIcon />
        </Button>
      </div>
      {changes.map((change) => {
        const { path, kind } = change
        const [folder, name] = splitPath(path)
        const { letter, label, className } = KINDS[kind]
        return (
          <div
            key={path}
            className="group/change flex h-7 items-center rounded-md pr-1 focus-within:bg-sidebar-accent hover:bg-sidebar-accent"
          >
            <button
              type="button"
              title={path}
              disabled={kind === "deleted"}
              className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-2 text-left outline-none"
              onClick={() =>
                openInEditor(fullPath(root, path), undefined, true)
              }
            >
              <LanguageIcon icon={iconForFile(name)} />
              <span
                className={cn("shrink-0", kind === "deleted" && "line-through")}
              >
                {name}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {folder.replace(/\/$/, "")}
              </span>
            </button>
            <span className="hidden group-focus-within/change:flex group-hover/change:flex">
              {onDiscard && kind !== "conflict" && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Discard changes in ${name}`}
                  title="Discard changes"
                  disabled={disabled}
                  onClick={() => onDiscard(change)}
                >
                  <Undo2Icon />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`${moveLabel} ${name}`}
                title={moveLabel}
                disabled={disabled}
                onClick={() => onMove([change])}
              >
                <MoveIcon />
              </Button>
            </span>
            <span
              title={label}
              className={cn("w-5 text-center text-xs font-medium", className)}
            >
              {letter}
            </span>
          </div>
        )
      })}
    </section>
  )
}
