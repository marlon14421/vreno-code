/**
 * Prompt box with project controls, attachments, suggestions for / and @, and the model,
 * effort and permission controls.
 */

import { useEffect, useMemo, useRef, useState } from "react"
import {
  type LucideIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  FolderIcon,
  MessageCircleIcon,
  PaperclipIcon,
  ShieldCheckIcon,
  SquareIcon,
  XIcon,
} from "lucide-react"

import { DictateButton } from "@/components/chat/dictate-button"
import { EffortPicker } from "@/components/chat/effort-picker"
import { FallbackButton } from "@/components/chat/fallback-button"
import { iconForFile, LanguageIcon } from "@/components/chat/language-icon"
import { ProjectBar } from "@/components/chat/project-bar"
import {
  type Suggestion,
  SuggestionMenu,
} from "@/components/chat/suggestion-menu"
import { AgentLogos } from "@/components/providers/agent-logos"
import { ModelPicker } from "@/components/providers/model-picker"
import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentGroup,
  AttachmentTitle,
} from "@/components/ui/attachment"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { backend } from "@/lib/api"
import { AUTO } from "@/lib/auto"
import {
  copyFor,
  findSkills,
  skillItems,
  type SkillItem,
} from "@/lib/extensions"
import { baseName, isRemote, MODES } from "@/lib/format"
import {
  findMention,
  insertMention,
  openFolder,
  rankMentions,
} from "@/lib/mentions"
import { currentFolder, isRunning, useApp, useSelection } from "@/lib/store"
import type { Chat, PermissionMode, ProjectFile } from "@/lib/types"

const NO_FILES: ProjectFile[] = []

export function Composer() {
  const chatId = useApp((state) => state.activeChatId)
  const running = useApp((state) => isRunning(state, state.activeChatId))
  const send = useApp((state) => state.send)
  const interrupt = useApp((state) => state.interrupt)
  const sendKey = useApp((state) => state.settings.sendKey)
  const { providerId } = useSelection()
  const [text, setText] = useState("")
  const [caret, setCaret] = useState(0)
  const [files, setFiles] = useState<string[]>([])
  const [skill, setSkill] = useState<SkillItem | null>(null)
  const [chats, setChats] = useState<Chat[]>([])
  const [active, setActive] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(
    () =>
      useApp.subscribe(({ promptAddition }, before) => {
        if (!promptAddition || promptAddition === before.promptAddition) return
        setText((known) =>
          known && !/\s$/.test(known)
            ? `${known} ${promptAddition.text}`
            : known + promptAddition.text
        )
        requestAnimationFrame(() => {
          const field = input.current
          field?.focus()
          field?.setSelectionRange(field.value.length, field.value.length)
        })
      }),
    []
  )

  const canSend = (text.trim().length > 0 || skill !== null) && !running

  const replaceText = (next: string, position: number) => {
    setText(next)
    setCaret(position)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.setSelectionRange(position, position)
    })
  }

  const suggestions = useSuggestions({
    text,
    caret,
    hasSkill: skill !== null,
    onSkill: (picked) => {
      setSkill(picked)
      replaceText("", 0)
    },
    onChat: (chat, next, position) => {
      setChats((known) => [...known.filter(({ id }) => id !== chat.id), chat])
      replaceText(next, position)
    },
    onText: replaceText,
  })
  const menu = dismissed ? null : suggestions
  const highlighted = menu?.items.length ? active % menu.items.length : 0

  const submit = async () => {
    if (!canSend) return
    const draft = { text, files, skill, chats }
    setText("")
    setFiles([])
    setSkill(null)
    setChats([])
    const sent = await send({
      ...draft,
      text: text.trim(),
      skill: skill && copyFor(skill, providerId),
    })
    if (sent) return
    setText(draft.text)
    setFiles(draft.files)
    setSkill(draft.skill)
    setChats(draft.chats)
  }

  const attach = async () => {
    const picked = await backend.pickFiles()
    setFiles((known) => [...new Set([...known, ...picked])])
    input.current?.focus()
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (menu?.items.length) {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
      if (step) {
        event.preventDefault()
        const count = menu.items.length
        setActive((highlighted + step + count) % count)
        return
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault()
        setActive(0)
        const item = menu.items[highlighted]
        if (event.key === "Tab" && item.open) item.open()
        else item.pick()
        return
      }
    }
    if (menu && event.key === "Escape") {
      setDismissed(true)
    } else if (event.key === "Backspace" && !text && (skill || chats.length)) {
      if (chats.length) setChats(chats.slice(0, -1))
      else setSkill(null)
    } else if (
      event.key === "Enter" &&
      (sendKey === "enter" ? !event.shiftKey : event.ctrlKey || event.metaKey)
    ) {
      event.preventDefault()
      void submit()
    } else if (event.key === "Escape" && running) {
      interrupt()
    }
  }

  return (
    <InputGroup>
      {menu && (
        <SuggestionMenu
          label={menu.label}
          items={menu.items}
          active={highlighted}
        />
      )}
      <ProjectBar />
      {(files.length > 0 || skill || chats.length > 0) && (
        <InputGroupAddon align="block-start">
          <AttachmentGroup>
            {skill && (
              <Chip
                label={`/${skill.name}`}
                title={skill.description}
                onRemove={() => setSkill(null)}
              />
            )}
            {chats.map((chat) => (
              <Chip
                key={chat.id}
                label={chat.title}
                title="Chat"
                onRemove={() =>
                  setChats((known) => known.filter(({ id }) => id !== chat.id))
                }
              />
            ))}
            {files.map((file) => (
              <Chip
                key={file}
                label={baseName(file)}
                title={file}
                onRemove={() =>
                  setFiles((known) => known.filter((path) => path !== file))
                }
              />
            ))}
          </AttachmentGroup>
        </InputGroupAddon>
      )}
      <InputGroupTextarea
        ref={input}
        autoFocus
        rows={1}
        value={text}
        aria-label="Message"
        placeholder={
          chatId
            ? "Reply to the agent…"
            : "What should we build? / for skills, @ for files"
        }
        className="max-h-60 min-h-11 px-3 pt-3"
        onChange={(event) => {
          setText(event.target.value)
          setCaret(event.target.selectionStart)
          setActive(0)
          setDismissed(false)
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
      />
      <InputGroupAddon align="block-end" className="@container flex-wrap gap-1">
        <InputGroupButton
          size="icon-xs"
          aria-label="Attach files"
          onClick={() => void attach()}
        >
          <PaperclipIcon />
        </InputGroupButton>
        <ModelPicker />
        <EffortPicker />
        <PermissionMenu />
        <FallbackButton />
        <span className="ml-auto flex items-center gap-1">
          <DictateButton onFocus={() => input.current?.focus()} />
          {running ? (
            <InputGroupButton
              variant="default"
              size="icon-xs"
              aria-label="Stop the agent"
              onClick={interrupt}
            >
              <SquareIcon className="fill-current" />
            </InputGroupButton>
          ) : (
            <InputGroupButton
              variant="default"
              size="icon-xs"
              className="aria-disabled:opacity-40"
              aria-label="Send"
              aria-disabled={!canSend}
              onClick={() => void submit()}
            >
              <ArrowUpIcon />
            </InputGroupButton>
          )}
        </span>
      </InputGroupAddon>
    </InputGroup>
  )
}

function Chip({
  label,
  title,
  onRemove,
}: {
  label: string
  title: string
  onRemove: () => void
}) {
  return (
    <Attachment size="xs">
      <AttachmentContent>
        <AttachmentTitle title={title}>{label}</AttachmentTitle>
      </AttachmentContent>
      <AttachmentActions>
        <AttachmentAction aria-label={`Remove ${label}`} onClick={onRemove}>
          <XIcon />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  )
}

function useSuggestions({
  text,
  caret,
  hasSkill,
  onSkill,
  onChat,
  onText,
}: {
  text: string
  caret: number
  hasSkill: boolean
  onSkill: (skill: SkillItem) => void
  onChat: (chat: Chat, text: string, caret: number) => void
  onText: (text: string, caret: number) => void
}): { label: string; items: Suggestion[] } | null {
  const extensions = useApp((state) => state.extensions)
  const settings = useApp((state) => state.extensionSettings)
  const allChats = useApp((state) => state.chats)
  const activeChatId = useApp((state) => state.activeChatId)
  const folder = useApp(currentFolder)
  const mention = findMention(text, caret)
  const files = useProjectFiles(mention ? folder : null)
  const skills = useMemo(
    () =>
      hasSkill || !text.startsWith("/") || isRemote(folder)
        ? null
        : findSkills(skillItems(extensions, settings), text),
    [extensions, settings, text, hasSkill, folder]
  )

  if (mention) {
    const mentions = rankMentions(
      mention.text,
      files,
      allChats.filter(({ id }) => id !== activeChatId)
    )
    return {
      label: "Files and chats",
      items: mentions.map((entry): Suggestion => {
        if (entry.type === "chat") {
          const { chat } = entry
          const next = insertMention(text, mention, null)
          return {
            key: chat.id,
            label: chat.title,
            detail: "Chat",
            icon: <MenuIcon icon={MessageCircleIcon} />,
            pick: () => onChat(chat, next.text, next.caret),
          }
        }
        const { path, isFolder } = entry.file
        const next = insertMention(text, mention, isFolder ? `${path}/` : path)
        return {
          key: path,
          label: baseName(path),
          detail: path.includes("/") ? path : undefined,
          icon: isFolder ? (
            <MenuIcon icon={FolderIcon} />
          ) : (
            <LanguageIcon icon={iconForFile(baseName(path))} />
          ),
          pick: () => onText(next.text, next.caret),
          open: isFolder
            ? () => {
                const inside = openFolder(text, mention, path)
                onText(inside.text, inside.caret)
              }
            : undefined,
        }
      }),
    }
  }
  return (
    skills && {
      label: "Skills",
      items: skills.map((item) => ({
        key: item.key,
        label: item.name,
        detail: item.description,
        trailing: <AgentLogos ids={item.agents} />,
        pick: () => onSkill(item),
      })),
    }
  )
}

function useProjectFiles(folder: string | null) {
  const [loaded, setLoaded] = useState<{
    folder: string
    files: ProjectFile[]
  } | null>(null)
  useEffect(() => {
    if (!folder) return
    let current = true
    void backend.projectFiles(folder).then((files) => {
      if (current) setLoaded({ folder, files })
    })
    return () => {
      current = false
    }
  }, [folder])
  return loaded && loaded.folder === folder ? loaded.files : NO_FILES
}

function MenuIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon className="size-4 shrink-0 text-muted-foreground" />
}

function PermissionMenu() {
  const { providerId, config } = useSelection()
  const catalog = useApp((state) => state.catalogs[providerId ?? ""])
  const configure = useApp((state) => state.configure)
  const modes =
    providerId === AUTO
      ? (Object.keys(MODES) as PermissionMode[])
      : (catalog?.modes ?? ["ask"])
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<InputGroupButton className="min-w-0" />}>
        <ShieldCheckIcon data-icon="inline-start" />
        <span className="truncate">{MODES[config.mode].label}</span>
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Permission</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={config.mode}
            onValueChange={(mode: PermissionMode) => configure({ mode })}
          >
            {(Object.keys(MODES) as PermissionMode[]).map((mode) => (
              <DropdownMenuRadioItem
                key={mode}
                value={mode}
                disabled={!modes.includes(mode)}
              >
                <span className="flex flex-col">
                  {MODES[mode].label}
                  <span className="text-xs text-muted-foreground">
                    {modes.includes(mode)
                      ? MODES[mode].description
                      : "Not supported by this agent"}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
