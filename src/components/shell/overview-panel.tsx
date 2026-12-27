/**
 * Overview tab with context usage, plan limits, connected agents, MCP servers and all
 * files the agent changed in the current chat.
 */

import { FolderOpenIcon } from "lucide-react"

import { DiffStat } from "@/components/chat/diff-view"
import { iconForFile, LanguageIcon } from "@/components/chat/language-icon"
import { ActiveExtensions } from "@/components/extensions/active-extensions"
import { AccountBadge } from "@/components/providers/account-badge"
import { ProviderIcon } from "@/components/providers/provider-icon"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { backend } from "@/lib/api"
import { baseName, isRemote, relativePath } from "@/lib/format"
import { Session } from "@/components/shell/session-info"
import { isUsable, useApp } from "@/lib/store"
import { count } from "@/lib/transcript"
import type { FileChange } from "@/lib/types"

export function OverviewPanel({
  files,
  folder,
}: {
  files: FileChange[]
  folder: string | null
}) {
  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-6 px-3 pt-2 pb-4">
        {folder && <Folder path={folder} />}
        <Session />
        <Agents />
        <ActiveExtensions />
        <Output files={files} folder={folder ?? ""} />
      </div>
    </ScrollArea>
  )
}

function Folder({ path }: { path: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="truncate font-medium" title={path}>
        {baseName(path)}
      </span>
      {!isRemote(path) && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Show folder"
          onClick={() => void backend.reveal(path)}
        >
          <FolderOpenIcon />
        </Button>
      )}
    </div>
  )
}

function Agents() {
  const providers = useApp((state) => state.providers)
  const status = useApp((state) => state.status)
  const disabledProviders = useApp((state) => state.disabledProviders)
  const catalogs = useApp((state) => state.catalogs)
  const connected = providers.filter(({ id }) =>
    isUsable({ status, disabledProviders }, id)
  )
  return (
    <section className="flex flex-col gap-2 text-xs">
      <h3 className="text-muted-foreground">Providers</h3>
      {connected.map(({ id, name }) => (
        <div key={id} className="flex items-center gap-2">
          <ProviderIcon id={id} />
          <span className="truncate">{name}</span>
          <AccountBadge id={id} />
          <span className="ml-auto shrink-0 text-muted-foreground">
            {count(catalogs[id]?.models.length ?? 0, "model")}
          </span>
        </div>
      ))}
      <Button
        variant="outline"
        size="xs"
        className="self-start"
        onClick={() => useApp.setState({ providersOpen: true })}
      >
        {connected.length ? "Manage" : "Connect a provider"}
      </Button>
    </section>
  )
}

function Output({ files, folder }: { files: FileChange[]; folder: string }) {
  return (
    <section className="flex flex-col gap-2 text-xs">
      <h3 className="text-muted-foreground">Output</h3>
      {files.length === 0 && (
        <p className="text-muted-foreground">
          Files the agent creates or changes show up here.
        </p>
      )}
      {files.map((file) => (
        <button
          key={file.path}
          type="button"
          title={file.path}
          className="flex items-center justify-between gap-2 rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => void backend.reveal(file.path)}
        >
          <LanguageIcon
            icon={iconForFile(baseName(file.path))}
            className="size-3.5"
          />
          <span className="flex-1 truncate">
            {relativePath(file.path, folder)}
          </span>
          <DiffStat added={file.added} removed={file.removed} />
        </button>
      ))}
    </section>
  )
}
