/**
 * Left sidebar with new chat, search, a project filter and the chats by activity.
 */

import { useEffect, useState } from "react"
import {
  ChevronDownIcon,
  EllipsisIcon,
  FolderIcon,
  FolderPlusIcon,
  LayersIcon,
  PlugIcon,
  SearchIcon,
  ServerIcon,
  SettingsIcon,
  SquarePenIcon,
  Trash2Icon,
} from "lucide-react"

import { AgentLogos } from "@/components/providers/agent-logos"
import { UpdateButton } from "@/components/shell/update-button"
import { Logo } from "@/components/shell/logo"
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Kbd } from "@/components/ui/kbd"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { AUTO } from "@/lib/auto"
import { age, baseName, isRemote, samePath } from "@/lib/format"
import { folderOf, foldersOf, groupChats } from "@/lib/history"
import { isMac } from "@/lib/platform"
import { isRunning, useApp } from "@/lib/store"
import type { Chat } from "@/lib/types"
import { cn } from "@/lib/utils"

const PAGE = 30
const ALL = ""

export function AppSidebar() {
  const projects = useApp((state) => state.projects)
  const chats = useApp((state) => state.chats)
  const newChat = useApp((state) => state.newChat)
  // One string instead of a list, so streamed text does not render the sidebar again.
  const activeIds = useApp((state) =>
    state.chats
      .filter(
        ({ id }) =>
          isRunning(state, id) || (state.permissions[id]?.length ?? 0) > 0
      )
      .map(({ id }) => id)
      .join("\n")
  )
  const [chosen, setChosen] = useState(ALL)
  const [limit, setLimit] = useState(PAGE)
  const [deleting, setDeleting] = useState<Chat | null>(null)
  const modifier = isMac ? "⌘" : "Ctrl"

  const folders = foldersOf(projects, chats)
  const folder = folders.find((path) => samePath(path, chosen)) ?? ALL
  const { groups, hidden } = groupChats(
    folder ? chats.filter((chat) => samePath(folderOf(chat), folder)) : chats,
    new Set(activeIds.split("\n")),
    limit
  )

  // A chat opened from elsewhere, like the search, must not stay hidden by the filter.
  useEffect(
    () =>
      useApp.subscribe((state, before) => {
        if (state.activeChatId === before.activeChatId) return
        const chat = state.chats.find(({ id }) => id === state.activeChatId)
        if (!chat) return
        setChosen((path) =>
          path && samePath(folderOf(chat), path) ? path : ALL
        )
      }),
    []
  )

  return (
    <Sidebar>
      <SidebarHeader
        data-tauri-drag-region
        className={cn("gap-3 px-3 pt-3", isMac && "pt-9")}
      >
        <div className="pointer-events-none flex items-center gap-2 pl-1 text-sm font-semibold">
          <Logo className="size-5" />
          <span className="flex-1">Vreno Code</span>
          <Button
            variant="ghost"
            size="icon-sm"
            className="pointer-events-auto"
            aria-label="New chat"
            title={`New chat (${modifier} N)`}
            onClick={() => newChat(folder || undefined)}
          >
            <SquarePenIcon />
          </Button>
        </div>
        <button
          type="button"
          className="flex h-8 items-center gap-2 rounded-lg bg-sidebar-accent/60 px-2.5 text-sm text-muted-foreground outline-hidden hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          onClick={() => useApp.setState({ searchOpen: true })}
        >
          <SearchIcon className="size-4" />
          Search chats
          <Kbd className="ml-auto">{modifier} K</Kbd>
        </button>
        <FolderMenu
          folders={folders}
          folder={folder}
          onChoose={(path) => {
            setChosen(path)
            setLimit(PAGE)
          }}
        />
      </SidebarHeader>
      <SidebarContent className="gap-3 px-1 pt-1">
        {groups.map(({ label, chats }) => (
          <SidebarGroup key={label} className="py-0">
            <SidebarGroupLabel className="h-7">{label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {chats.map((chat) => (
                  <ChatRow key={chat.id} chat={chat} onDelete={setDeleting} />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
        {groups.length === 0 && (
          <p className="px-4 py-2 text-xs text-muted-foreground">
            No chats yet
          </p>
        )}
        {hidden > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="mx-2 mb-2 shrink-0 justify-start text-muted-foreground"
            onClick={() => setLimit(limit + PAGE)}
          >
            Show {Math.min(hidden, PAGE)} more
          </Button>
        )}
      </SidebarContent>
      <SidebarFooter className="px-3 pb-3">
        <SidebarMenu>
          <UpdateButton />
        </SidebarMenu>
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="flex-1 text-muted-foreground"
            onClick={() => useApp.setState({ providersOpen: true })}
          >
            <PlugIcon />
            Providers
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="flex-1 text-muted-foreground"
            title={`Settings (${modifier} ,)`}
            onClick={() => useApp.getState().openSettings()}
          >
            <SettingsIcon />
            Settings
          </Button>
        </div>
      </SidebarFooter>
      <DeleteDialog chat={deleting} onClose={() => setDeleting(null)} />
    </Sidebar>
  )
}

/** Chooses the project whose chats are shown, and opens or removes projects. */
function FolderMenu({
  folders,
  folder,
  onChoose,
}: {
  folders: string[]
  folder: string
  onChoose: (path: string) => void
}) {
  const projects = useApp((state) => state.projects)
  const addProject = useApp((state) => state.addProject)
  const removeProject = useApp((state) => state.removeProject)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            title={folder || undefined}
            className="-my-1 max-w-full justify-start self-start px-1.5 text-muted-foreground"
          />
        }
      >
        <FolderSymbol path={folder} />
        <span className="truncate">
          {folder ? baseName(folder) || "No folder" : "All projects"}
        </span>
        <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup value={folder} onValueChange={onChoose}>
          <DropdownMenuRadioItem value={ALL} closeOnClick>
            <FolderSymbol path={ALL} />
            All projects
          </DropdownMenuRadioItem>
          {folders.filter(Boolean).map((path) => (
            <DropdownMenuRadioItem
              key={path}
              value={path}
              title={path}
              closeOnClick
            >
              <FolderSymbol path={path} />
              <span className="truncate">{baseName(path)}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => {
              onChoose(ALL)
              void addProject()
            }}
          >
            <FolderPlusIcon />
            Open folder
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => {
              onChoose(ALL)
              useApp.setState({ editedConnection: "new" })
            }}
          >
            <ServerIcon />
            Open over SSH
          </DropdownMenuItem>
          {projects.includes(folder) && (
            <DropdownMenuItem
              onClick={() => {
                onChoose(ALL)
                removeProject(folder)
              }}
            >
              <Trash2Icon />
              <span className="truncate">
                Remove {baseName(folder)} from list
              </span>
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function FolderSymbol({ path }: { path: string }) {
  if (path === ALL) return <LayersIcon />
  return isRemote(path) ? <ServerIcon /> : <FolderIcon />
}

function ChatRow({
  chat,
  onDelete,
}: {
  chat: Chat
  onDelete: (chat: Chat) => void
}) {
  const active = useApp((state) => state.activeChatId === chat.id)
  const running = useApp((state) => isRunning(state, chat.id))
  const waiting = useApp(
    (state) => (state.permissions[chat.id]?.length ?? 0) > 0
  )
  const openChat = useApp((state) => state.openChat)
  const renameChat = useApp((state) => state.renameChat)
  const [editing, setEditing] = useState(false)
  const folder = folderOf(chat)
  const agent = chat.sessionProvider ?? chat.providerId

  if (editing) {
    return (
      <SidebarMenuItem>
        <SidebarInput
          autoFocus
          defaultValue={chat.title}
          aria-label="Chat name"
          onFocus={(event) => event.target.select()}
          onBlur={(event) => {
            const title = event.target.value.trim()
            if (title) renameChat(chat.id, title)
            setEditing(false)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur()
            if (event.key === "Escape") setEditing(false)
          }}
        />
      </SidebarMenuItem>
    )
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={active}
        title={chat.title}
        className="h-auto flex-col items-stretch gap-0.5 rounded-lg px-2.5 py-1.5 group-has-data-[sidebar=menu-action]/menu-item:pr-2.5"
        onClick={() => void openChat(chat.id)}
      >
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate">{chat.title}</span>
          <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums group-focus-within/menu-item:opacity-0 group-hover/menu-item:opacity-0">
            {waiting ? (
              <span className="font-medium text-foreground">Asks</span>
            ) : running ? (
              <Spinner className="size-3!" />
            ) : (
              age(chat.updatedAt)
            )}
          </span>
        </span>
        <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
          {agent && agent !== AUTO && (
            <AgentLogos ids={[agent]} className="size-3!" />
          )}
          <span className="truncate">{baseName(folder) || "No folder"}</span>
          {isRemote(folder) && <ServerIcon className="size-3!" />}
        </span>
      </SidebarMenuButton>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <SidebarMenuAction
              showOnHover
              aria-label={`Options for ${chat.title}`}
            />
          }
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-36">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => setEditing(true)}>
              <SquarePenIcon />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onDelete(chat)}
            >
              <Trash2Icon />
              Delete
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  )
}

function DeleteDialog({
  chat,
  onClose,
}: {
  chat: Chat | null
  onClose: () => void
}) {
  const deleteChat = useApp((state) => state.deleteChat)
  return (
    <AlertDialog
      open={chat !== null}
      onOpenChange={(open) => !open && onClose()}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
          <AlertDialogDescription>
            “{chat?.title}” will be removed for good.{" "}
            {chat?.workspaceBranch
              ? "Its workspace folder is removed too, unless it has unsaved changes. The branch stays."
              : "Files in your project stay as they are."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (chat) void deleteChat(chat.id)
              onClose()
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
