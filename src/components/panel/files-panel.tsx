/**
 * File browser for the project folder with a read-only preview.
 */

import { useCallback, useEffect, useState } from "react"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CodeIcon,
  FolderIcon,
  FolderOpenIcon,
  RefreshCwIcon,
} from "lucide-react"

import { iconForFile, LanguageIcon } from "@/components/chat/language-icon"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { backend } from "@/lib/api"
import { openInEditor } from "@/lib/editor"
import { baseName, isRemote, relativePath } from "@/lib/format"
import type { FolderEntry, TextFile } from "@/lib/types"

type Loaded<T> = { data: T } | { error: string } | null

function useLoaded<T>(load: () => Promise<T>): Loaded<T> {
  const [result, setResult] = useState<Loaded<T>>(null)
  useEffect(() => {
    let current = true
    load().then(
      (data) => current && setResult({ data }),
      (error) => current && setResult({ error: String(error) })
    )
    return () => {
      current = false
    }
  }, [load])
  return result
}

export function FilesPanel({
  folder,
  revision,
}: {
  folder: string | null
  revision: number
}) {
  const [refreshes, setRefreshes] = useState(0)
  const [file, setFile] = useState<string | null>(null)
  if (!folder) {
    return (
      <p className="p-4 text-xs text-muted-foreground">
        Open a folder to browse its files.
      </p>
    )
  }
  const version = `${revision}:${refreshes}`
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 px-1 text-xs">
        {file && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Back to files"
            onClick={() => setFile(null)}
          >
            <ChevronLeftIcon />
          </Button>
        )}
        <span className="flex-1 truncate px-1" title={file ?? folder}>
          {file ? relativePath(file, folder) : baseName(folder)}
        </span>
        {file && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Open in the editor"
            title="Open in the editor"
            onClick={() => openInEditor(file)}
          >
            <CodeIcon />
          </Button>
        )}
        {!isRemote(folder) && (
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Show in file manager"
            onClick={() => void backend.reveal(file ?? folder)}
          >
            <FolderOpenIcon />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Refresh"
          onClick={() => setRefreshes((value) => value + 1)}
        >
          <RefreshCwIcon />
        </Button>
      </div>
      {file && (
        <Preview key={file} root={folder} path={file} version={version} />
      )}
      <ScrollArea className={file ? "hidden" : "min-h-0 flex-1"}>
        <div className="px-0.5 pb-3">
          <Folder
            root={folder}
            path={folder}
            depth={0}
            version={version}
            onOpen={setFile}
          />
        </div>
      </ScrollArea>
    </div>
  )
}

interface TreeProps {
  root: string
  path: string
  depth: number
  version: string
  onOpen: (path: string) => void
}

function Folder({ path, ...props }: TreeProps) {
  const { root, version, depth } = props
  const load = useCallback(() => {
    void version
    return backend.listFolder(root, path)
  }, [root, path, version])
  const result = useLoaded(load)
  if (!result) return <Spinner className="m-2 size-3" />
  if ("error" in result) return <Note depth={depth}>{result.error}</Note>
  if (result.data.length === 0) return <Note depth={depth}>Empty folder</Note>
  return result.data.map((entry) => (
    <TreeRow key={entry.path} entry={entry} {...props} />
  ))
}

function Note({ depth, children }: { depth: number; children: string }) {
  return (
    <p
      style={{ paddingLeft: `${depth * 0.875 + 0.5}rem` }}
      className="py-1 text-xs text-muted-foreground"
    >
      {children}
    </p>
  )
}

function TreeRow({
  entry,
  depth,
  ...props
}: Omit<TreeProps, "path"> & { entry: FolderEntry }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        title={entry.path}
        aria-expanded={entry.isFolder ? open : undefined}
        style={{ paddingLeft: `${depth * 0.875 + 0.5}rem` }}
        className="w-full justify-start gap-1.5 font-normal"
        onClick={() =>
          entry.isFolder ? setOpen(!open) : props.onOpen(entry.path)
        }
      >
        {entry.isFolder ? (
          <>
            <ChevronRightIcon
              className={open ? "size-3 rotate-90" : "size-3"}
            />
            {open ? (
              <FolderOpenIcon className="text-muted-foreground" />
            ) : (
              <FolderIcon className="text-muted-foreground" />
            )}
          </>
        ) : (
          <>
            <span className="w-3" />
            <LanguageIcon icon={iconForFile(entry.name)} />
          </>
        )}
        <span className="truncate">{entry.name}</span>
      </Button>
      {open && <Folder path={entry.path} depth={depth + 1} {...props} />}
    </>
  )
}

function Preview({
  root,
  path,
  version,
}: {
  root: string
  path: string
  version: string
}) {
  const load = useCallback((): Promise<TextFile> => {
    void version
    return backend.readFile(root, path)
  }, [root, path, version])
  const result = useLoaded(load)
  if (!result) return <Spinner className="m-4" />
  if ("error" in result) {
    return <p className="p-4 text-xs text-muted-foreground">{result.error}</p>
  }
  const { text, truncated } = result.data
  const lines = text.replace(/\n$/, "").split("\n").length
  return (
    <div className="min-h-0 flex-1 overflow-auto font-mono text-xs leading-5">
      <div className="flex w-max min-w-full py-2">
        <pre
          aria-hidden="true"
          className="sticky left-0 bg-sidebar px-3 text-right text-muted-foreground/60 select-none"
        >
          {Array.from({ length: lines }, (_, index) => index + 1).join("\n")}
        </pre>
        <pre className="pr-4 select-text">{text}</pre>
      </div>
      {truncated && (
        <p className="p-3 text-muted-foreground">
          Only the first 2 MB are shown.
        </p>
      )}
    </div>
  )
}
