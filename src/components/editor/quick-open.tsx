/**
 * Opens a project file by typing a part of its name.
 */

import { useDeferredValue, useEffect, useState } from "react"

import { iconForFile, LanguageIcon } from "@/components/chat/language-icon"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { backend } from "@/lib/api"
import { fullPath, openInEditor, useEditor } from "@/lib/editor"
import { baseName } from "@/lib/format"
import { rankMentions } from "@/lib/mentions"
import type { ProjectFile } from "@/lib/types"

export function QuickOpen({ root }: { root: string }) {
  const isOpen = useEditor((state) => state.quickOpen)
  const close = () => useEditor.setState({ quickOpen: false })
  return (
    <CommandDialog
      open={isOpen}
      onOpenChange={(quickOpen) => useEditor.setState({ quickOpen })}
      title="Open a file"
      description="Type a part of the file name"
    >
      <Files root={root} onDone={close} />
    </CommandDialog>
  )
}

function Files({ root, onDone }: { root: string; onDone: () => void }) {
  const [files, setFiles] = useState<ProjectFile[] | null>(null)
  const [query, setQuery] = useState("")
  const search = useDeferredValue(query)

  useEffect(() => {
    let isCurrent = true
    backend.projectFiles(root).then(
      (found) =>
        isCurrent && setFiles(found.filter(({ isFolder }) => !isFolder)),
      () => isCurrent && setFiles([])
    )
    return () => {
      isCurrent = false
    }
  }, [root])

  const found = rankMentions(search, files ?? [], []).flatMap((entry) =>
    entry.type === "file" ? [entry.file.path] : []
  )

  return (
    <Command shouldFilter={false}>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Open a file by name"
      />
      <CommandList>
        <CommandEmpty>
          {files ? "No file found." : "Loading files…"}
        </CommandEmpty>
        <CommandGroup>
          {found.map((path) => (
            <CommandItem
              key={path}
              value={path}
              onSelect={() => {
                onDone()
                openInEditor(fullPath(root, path))
              }}
            >
              <LanguageIcon icon={iconForFile(baseName(path))} />
              <span>{baseName(path)}</span>
              <span className="ml-auto truncate text-xs text-muted-foreground">
                {path}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  )
}
