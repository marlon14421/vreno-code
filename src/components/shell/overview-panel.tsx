/**
 * Overview tab: usage of the chat and the plan, the files the agent changed, and what is set
 * up for it.
 */

import type { ReactNode } from "react"
import { FolderOpenIcon } from "lucide-react"

import { DiffStat } from "@/components/chat/diff-view"
import { iconForFile, LanguageIcon } from "@/components/chat/language-icon"
import { ActiveExtensions } from "@/components/extensions/active-extensions"
import { AccountBadge } from "@/components/providers/account-badge"
import { AgentLogos } from "@/components/providers/agent-logos"
import { ProviderIcon } from "@/components/providers/provider-icon"
import { PanelGroup } from "@/components/shell/panel-group"
import { Session } from "@/components/shell/session-info"
import { Button } from "@/components/ui/button"
import { ScrollArea } from "@/components/ui/scroll-area"
import { backend } from "@/lib/api"
import { baseName, isRemote, relativePath, splitPath } from "@/lib/format"
import { isUsable, useApp } from "@/lib/store"
import { count } from "@/lib/transcript"
import type { FileChange } from "@/lib/types"

const MAX_LOGOS = 5

export function OverviewPanel({
  files,
  folder,
}: {
  files: FileChange[]
  folder: string | null
}) {
  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-5 pr-2 pb-4 pl-1">
        {folder && <Folder path={folder} />}
        <div
          data-surface="card"
          className="p-3.5 [&_[data-slot=progress-track]]:bg-(--fill-hover)"
        >
          <Session />
        </div>
        <Changes files={files} folder={folder ?? ""} />
        <section className="flex flex-col px-2 text-xs">
          <Heading>Setup</Heading>
          <Agents />
          <ActiveExtensions />
        </section>
      </div>
    </ScrollArea>
  )
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="flex h-7 items-center gap-1.5 text-xs font-medium text-muted-foreground">
      {children}
    </h3>
  )
}

function Folder({ path }: { path: string }) {
  return (
    <div className="-mb-2 flex h-8 items-center justify-between gap-2 px-2">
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
  const manage = () => useApp.setState({ providersOpen: true })
  if (connected.length === 0) {
    return (
      <Button
        variant="outline"
        size="xs"
        className="my-1 self-start"
        onClick={manage}
      >
        Connect a provider
      </Button>
    )
  }
  return (
    <PanelGroup
      title="Providers"
      count={connected.length}
      onManage={manage}
      hint={
        <AgentLogos
          ids={connected.slice(0, MAX_LOGOS).map(({ id }) => id)}
          className="size-3.5"
        />
      }
    >
      <ul className="flex flex-col gap-1.5 py-1 pl-4.5">
        {connected.map(({ id, name }) => (
          <li key={id} className="flex items-center gap-2">
            <ProviderIcon id={id} className="size-3.5" />
            <span className="truncate">{name}</span>
            <AccountBadge id={id} />
            <span className="ml-auto shrink-0 text-muted-foreground">
              {count(catalogs[id]?.models.length ?? 0, "model")}
            </span>
          </li>
        ))}
      </ul>
    </PanelGroup>
  )
}

function Changes({ files, folder }: { files: FileChange[]; folder: string }) {
  return (
    <section className="flex flex-col text-xs">
      <div className="px-2">
        <Heading>
          Changes
          {files.length > 0 && (
            <span className="font-normal tabular-nums">{files.length}</span>
          )}
        </Heading>
      </div>
      {files.length === 0 && (
        <p className="px-2 text-muted-foreground">
          Files the agent creates or changes show up here.
        </p>
      )}
      {files.map((file) => {
        const [parent, name] = splitPath(relativePath(file.path, folder))
        return (
          <button
            key={file.path}
            type="button"
            title={file.path}
            className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => void backend.reveal(file.path)}
          >
            <LanguageIcon icon={iconForFile(name)} className="size-4" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-sm">{name}</span>
              {parent && (
                <span className="truncate text-muted-foreground">
                  {parent.replace(/\/$/, "")}
                </span>
              )}
            </span>
            <DiffStat added={file.added} removed={file.removed} />
          </button>
        )
      })}
    </section>
  )
}
