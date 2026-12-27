/**
 * Left sidebar with new chat, search, projects and their chats.
 */

import { useState } from "react"
import {
  ChevronRightIcon,
  EllipsisIcon,
  FolderIcon,
  FolderPlusIcon,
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
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Kbd } from "@/components/ui/kbd"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { AUTO } from "@/lib/auto"
import { age, baseName, isRemote, samePath } from "@/lib/format"
import { isMac } from "@/lib/platform"
import { isRunning, useApp } from "@/lib/store"
import type { Chat } from "@/lib/types"
import { cn } from "@/lib/utils"

function folderOf({ project, cwd }: Chat) {
  return project ?? cwd
}

export function AppSidebar() {
  const projects = useApp((state) => state.projects)
  const chats = useApp((state) => state.chats)
  const newChat = useApp((state) => state.newChat)
  const addProject = useApp((state) => state.addProject)
  const [deleting, setDeleting] = useState<Chat | null>(null)
  const modifier = isMac ? "⌘" : "Ctrl"
  const others = chats.filter(
    (chat) => !projects.some((path) => samePath(path, folderOf(chat)))
  )
  const otherFolders = [...new Set(others.map(folderOf))]

  return (
    <Sidebar>
      <SidebarHeader
        data-tauri-drag-region
        className={cn("pt-3", isMac && "pt-9")}
      >
        <div className="pointer-events-none flex items-center gap-2 px-2 pb-2 text-sm font-semibold">
          <Logo className="size-5" />
          Vreno Code
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={() => newChat()}>
              <SquarePenIcon />
              <span>New chat</span>
              <Kbd className="ml-auto">{modifier} N</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={() => useApp.setState({ searchOpen: true })}
            >
              <SearchIcon />
              <span>Search chats</span>
              <Kbd className="ml-auto">{modifier} K</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Projects</SidebarGroupLabel>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<SidebarGroupAction aria-label="Open folder" />}
            >
              <FolderPlusIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => void addProject()}>
                  <FolderPlusIcon />
                  Open folder
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => useApp.setState({ editedConnection: "new" })}
                >
                  <ServerIcon />
                  Open over SSH
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <SidebarGroupContent>
            <SidebarMenu>
              {projects.length === 0 && (
                <SidebarMenuItem>
                  <SidebarMenuButton onClick={() => void addProject()}>
                    <FolderPlusIcon />
                    <span>Open folder</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
              {projects.map((path) => (
                <Project
                  key={path}
                  path={path}
                  chats={chats.filter((chat) => samePath(folderOf(chat), path))}
                  onDelete={setDeleting}
                />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {otherFolders.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel>Other folders</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {otherFolders.map((path) => (
                  <Project
                    key={path}
                    path={path}
                    isOther
                    chats={others.filter((chat) => folderOf(chat) === path)}
                    onDelete={setDeleting}
                  />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <UpdateButton />
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={() => useApp.setState({ providersOpen: true })}
            >
              <PlugIcon />
              <span>Providers</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={() => useApp.getState().openSettings()}>
              <SettingsIcon />
              <span>Settings</span>
              <Kbd className="ml-auto">{modifier} ,</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <DeleteDialog chat={deleting} onClose={() => setDeleting(null)} />
    </Sidebar>
  )
}

const PAGE = 8
const MAX_LOGOS = 4

function Project({
  path,
  chats,
  isOther = false,
  onDelete,
}: {
  path: string
  isOther?: boolean
  chats: Chat[]
  onDelete: (chat: Chat) => void
}) {
  const newChat = useApp((state) => state.newChat)
  const removeProject = useApp((state) => state.removeProject)
  const [limit, setLimit] = useState(PAGE)
  const sources = [
    ...new Set(
      chats.flatMap(
        ({ sessionProvider, providerId }) => sessionProvider ?? providerId ?? []
      )
    ),
  ]
    .filter((id) => id !== AUTO)
    .slice(0, MAX_LOGOS)
  const isActive = useApp((state) =>
    chats.some(({ id }) => id === state.activeChatId)
  )
  return (
    <Collapsible defaultOpen={!isOther || isActive} render={<li />}>
      <div className="group/menu-item relative">
        <CollapsibleTrigger
          render={<SidebarMenuButton title={path} className="group/project" />}
        >
          {isRemote(path) ? <ServerIcon /> : <FolderIcon />}
          <span className="min-w-0 truncate">
            {baseName(path) || "No folder"}
          </span>
          <span className="ml-auto flex overflow-visible group-focus-within/menu-item:opacity-0 group-hover/menu-item:opacity-0">
            <AgentLogos ids={sources} className="size-3.5" />
          </span>
          <ChevronRightIcon className="order-first transition-[rotate] group-aria-expanded/project:rotate-90" />
        </CollapsibleTrigger>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuAction
                showOnHover
                aria-label={`Options for ${baseName(path)}`}
              />
            }
          >
            <EllipsisIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-44">
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => newChat(path)}>
                <SquarePenIcon />
                New chat
              </DropdownMenuItem>
              {!isOther && (
                <DropdownMenuItem onClick={() => removeProject(path)}>
                  <Trash2Icon />
                  Remove from list
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <CollapsibleContent>
        <SidebarMenu className="pt-0.5 pl-4">
          {chats.slice(0, limit).map((chat) => (
            <ChatRow key={chat.id} chat={chat} onDelete={onDelete} />
          ))}
          {chats.length > limit && (
            <SidebarMenuItem>
              <SidebarMenuButton
                className="text-muted-foreground"
                onClick={() => setLimit(limit + 25)}
              >
                <span>Show {chats.length - limit} more</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          {chats.length === 0 && (
            <SidebarMenuItem className="px-2 py-1 text-xs text-muted-foreground">
              No chats yet
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </CollapsibleContent>
    </Collapsible>
  )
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
        className="pr-11"
        onClick={() => void openChat(chat.id)}
      >
        <span>{chat.title}</span>
      </SidebarMenuButton>
      <SidebarMenuBadge className="font-normal text-muted-foreground group-focus-within/menu-item:opacity-0 group-hover/menu-item:opacity-0">
        {waiting ? (
          <span className="text-foreground">Asks</span>
        ) : running ? (
          <Spinner className="size-3" />
        ) : (
          age(chat.updatedAt)
        )}
      </SidebarMenuBadge>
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
