/**
 * Row inside the prompt box for the project: computer, branch, separate workspace and
 * environments. Everything a project does not have stays hidden. Branches that only exist on
 * GitHub are loaded when the menu opens.
 */

import { useState } from "react"
import {
  ChevronDownIcon,
  CloudDownloadIcon,
  GitBranchIcon,
  GitForkIcon,
  PackageIcon,
  SearchIcon,
} from "lucide-react"

import { SshPicker } from "@/components/chat/ssh-picker"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
} from "@/components/ui/input-group"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Spinner } from "@/components/ui/spinner"
import { backend } from "@/lib/api"
import { isRemote } from "@/lib/format"
import { isRunning, useApp } from "@/lib/store"
import type { ProjectInfo } from "@/lib/types"

export function ProjectBar() {
  const chat = useApp((state) =>
    state.chats.find(({ id }) => id === state.activeChatId)
  )
  const draftProject = useApp((state) => state.draftProject)
  const project = chat ? (chat.project ?? chat.cwd) : draftProject
  const info = useApp((state) =>
    project ? state.projectInfo[project] : undefined
  )
  const hasBranches = Boolean(info?.branches.names.length)
  return (
    <InputGroupAddon align="block-start" className="flex-wrap gap-1 pb-0">
      <SshPicker />
      {project && info && hasBranches && (
        <>
          <BranchPicker
            key={project}
            project={project}
            info={info}
            fixed={chat?.workspaceBranch ?? null}
          />
          {!isRemote(project) && (
            <WorkspaceToggle
              started={chat !== undefined}
              active={Boolean(chat?.workspaceBranch)}
            />
          )}
        </>
      )}
      {info && info.environments.length > 0 && (
        <EnvironmentMenu names={info.environments} />
      )}
    </InputGroupAddon>
  )
}

type Hosted = { names: string[] } | { error: string } | null

function BranchPicker({
  project,
  info,
  fixed,
}: {
  project: string
  info: ProjectInfo
  fixed: string | null
}) {
  const [open, setOpen] = useState(false)
  const [hosted, setHosted] = useState<Hosted>(null)
  const [switching, setSwitching] = useState(false)
  const running = useApp((state) => isRunning(state, state.activeChatId))
  const base = useApp((state) =>
    state.activeChatId || !state.draftWorkspace ? null : state.draftBase
  )
  const pickBranch = useApp((state) => state.pickBranch)
  const { names, current, host } = info.branches
  const shown = fixed ?? base ?? current ?? "No branch"
  if (fixed) {
    return (
      <InputGroupText className="px-1.5" title="Branch of this workspace">
        <GitBranchIcon />
        <span className="max-w-64 truncate">{fixed}</span>
      </InputGroupText>
    )
  }

  const load = async () => {
    setHosted(null)
    try {
      setHosted({ names: await backend.hostedBranches(project) })
    } catch (error) {
      setHosted({ error: String(error) })
    }
  }

  const pick = async (name: string, isHosted: boolean) => {
    setOpen(false)
    setSwitching(true)
    await pickBranch(name, isHosted)
    setSwitching(false)
  }

  return (
    <Popover
      open={open && !running}
      onOpenChange={(next) => {
        setOpen(next)
        if (next && host && !running) void load()
      }}
    >
      <PopoverTrigger
        render={
          <InputGroupButton
            aria-label={`Branch: ${shown}`}
            title={running ? "Wait until the agent is done" : "Switch branch"}
            aria-disabled={running || switching}
          />
        }
      >
        {switching ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <GitBranchIcon data-icon="inline-start" />
        )}
        <span className="max-w-48 truncate">{shown}</span>
        <ChevronDownIcon data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-72 p-0">
        <PopoverTitle className="sr-only">Branches</PopoverTitle>
        <Command>
          <CommandInput autoFocus placeholder="Search branches" />
          <CommandList>
            <CommandEmpty>
              <SearchIcon className="mx-auto size-4" />
              No branch found.
            </CommandEmpty>
            <CommandGroup heading="On this computer">
              {names.map((name) => (
                <CommandItem
                  key={name}
                  value={name}
                  data-checked={name === shown}
                  onSelect={() => void pick(name, false)}
                >
                  <span className="truncate">{name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
            {host && (
              <CommandGroup heading={`On ${host}`} forceMount>
                {hosted === null && (
                  <p className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
                    <Spinner /> Loading branches
                  </p>
                )}
                {hosted && "error" in hosted && (
                  <p className="px-2 py-1.5 text-sm wrap-anywhere text-muted-foreground">
                    Not reachable: {hosted.error}
                  </p>
                )}
                {hosted &&
                  "names" in hosted &&
                  hosted.names
                    .filter((name) => !names.includes(name))
                    .map((name) => (
                      <CommandItem
                        key={name}
                        value={`${host}: ${name}`}
                        data-checked={shown === `origin/${name}`}
                        onSelect={() => void pick(name, true)}
                      >
                        <CloudDownloadIcon />
                        <span className="truncate">{name}</span>
                      </CommandItem>
                    ))}
                {hosted &&
                  "names" in hosted &&
                  hosted.names.every((name) => names.includes(name)) && (
                    <p className="px-2 py-1.5 text-sm text-muted-foreground">
                      You already have all branches.
                    </p>
                  )}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function WorkspaceToggle({
  started,
  active,
}: {
  started: boolean
  active: boolean
}) {
  const wanted = useApp((state) => state.draftWorkspace)
  if (started) {
    return active ? (
      <InputGroupText
        className="px-1.5"
        title="This chat works in its own copy of the project"
      >
        <GitForkIcon />
        Workspace
      </InputGroupText>
    ) : null
  }
  return (
    <InputGroupButton
      variant={wanted ? "secondary" : "ghost"}
      aria-pressed={wanted}
      title={
        "Workspace\nWork in a separate copy with its own branch. Your folder stays untouched."
      }
      onClick={() => useApp.setState({ draftWorkspace: !wanted })}
    >
      <GitForkIcon data-icon="inline-start" />
      Workspace
    </InputGroupButton>
  )
}

function EnvironmentMenu({ names }: { names: string[] }) {
  const picked = useApp(
    (state) =>
      state.chats.find(({ id }) => id === state.activeChatId)?.environments ??
      (state.activeChatId ? NONE : state.draftEnvironments)
  ).filter((name) => names.includes(name))
  const toggle = useApp((state) => state.toggleEnvironment)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <InputGroupButton variant={picked.length ? "secondary" : "ghost"} />
        }
      >
        <PackageIcon data-icon="inline-start" />
        <span className="max-w-40 truncate">
          {picked.length ? picked.join(", ") : "Environment"}
        </span>
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            Passed to the agent and its commands
          </DropdownMenuLabel>
          {names.map((name) => (
            <DropdownMenuCheckboxItem
              key={name}
              checked={picked.includes(name)}
              onCheckedChange={() => toggle(name)}
            >
              {name}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const NONE: string[] = []
