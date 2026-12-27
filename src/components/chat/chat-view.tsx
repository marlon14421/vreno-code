/**
 * The conversation: messages, pending permission requests and the prompt box.
 */

import { memo } from "react"
import {
  ClockIcon,
  CopyIcon,
  FolderIcon,
  FolderPlusIcon,
  ServerIcon,
  TriangleAlertIcon,
} from "lucide-react"

import { Activity } from "@/components/chat/activity"
import { Composer } from "@/components/chat/composer"
import { DiffStat } from "@/components/chat/diff-view"
import { Markdown } from "@/components/chat/markdown"
import { RequestMenu } from "@/components/chat/request-menu"
import { ModelIcon } from "@/components/providers/model-icon"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { toast } from "@/components/ui/toast"
import { TraceLine, TraceTitle } from "@/components/ui/trace"
import { ROLES } from "@/lib/auto"
import { baseName, duration, hostOf, isRemote } from "@/lib/format"
import { useApp } from "@/lib/store"
import { blocks, plainText, summarize } from "@/lib/transcript"
import type { AssistantMessage, UserMessage } from "@/lib/types"

export function ChatView() {
  const chatId = useApp((state) => state.activeChatId)
  return (
    <div data-slot="chat-area" className="flex min-h-0 min-w-0 flex-1 flex-col">
      {chatId ? <Conversation key={chatId} chatId={chatId} /> : <Welcome />}
      <div
        data-slot="prompt-area"
        className="mx-auto w-full max-w-3xl px-2 pb-2"
      >
        <Permissions chatId={chatId} />
        <Composer key={chatId ?? "new"} />
      </div>
    </div>
  )
}

function Conversation({ chatId }: { chatId: string }) {
  const messages = useApp((state) => state.messages[chatId])
  const cwd = useApp(
    (state) => state.chats.find(({ id }) => id === chatId)?.cwd ?? ""
  )
  return (
    <div className="min-h-0 flex-1">
      <MessageScrollerProvider autoScroll defaultScrollPosition="end">
        <MessageScroller>
          <MessageScrollerViewport>
            <MessageScrollerContent className="mx-auto w-full max-w-3xl px-5 pt-6 pb-4">
              {messages?.map((message) => (
                <MessageScrollerItem
                  key={message.id}
                  messageId={message.id}
                  scrollAnchor={message.role === "user"}
                >
                  {message.role === "user" ? (
                    <UserRow message={message} />
                  ) : (
                    <AssistantRow message={message} cwd={cwd} />
                  )}
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
    </div>
  )
}

const UserRow = memo(function UserRow({ message }: { message: UserMessage }) {
  return (
    <Message align="end">
      <MessageContent>
        <Bubble variant="secondary" align="end">
          <BubbleContent className="whitespace-pre-wrap">
            {message.skill && (
              <span className="font-medium">/{message.skill} </span>
            )}
            {message.text}
            {message.chats?.map((title) => (
              <span key={title} className="block text-xs text-muted-foreground">
                Chat: {title}
              </span>
            ))}
            {message.files.map((file) => (
              <span
                key={file}
                title={file}
                className="block text-xs text-muted-foreground"
              >
                {baseName(file)}
              </span>
            ))}
          </BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  )
})

const AssistantRow = memo(function AssistantRow({
  message,
  cwd,
}: {
  message: AssistantMessage
  cwd: string
}) {
  const running = message.status === "running"
  const summary = summarize(message)
  const parts = blocks(message.parts)
  return (
    <Message>
      <MessageContent className="gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <ModelIcon
              model={message.modelName}
              providerId={message.providerId}
            />
            {message.modelName}
            {message.step && (
              <Badge variant="outline">{ROLES[message.step].label}</Badge>
            )}
            {message.replaces && <span>took over from {message.replaces}</span>}
          </div>
          {summary.label && (
            <div className="flex items-center gap-2 font-medium">
              {summary.label}
              <DiffStat added={summary.added} removed={summary.removed} />
            </div>
          )}
        </div>
        {parts.map((block, index) =>
          block.type === "text" ? (
            <Markdown key={block.id} text={block.text} />
          ) : (
            <Activity
              key={block.id}
              parts={block.parts}
              cwd={cwd}
              active={running && index === parts.length - 1}
            />
          )
        )}
        {running && parts.length === 0 && (
          <TraceLine status="running">
            <TraceTitle>Starting the agent</TraceTitle>
          </TraceLine>
        )}
        {message.error && (
          <Alert variant="destructive">
            <TriangleAlertIcon />
            <AlertTitle>The agent could not finish</AlertTitle>
            <AlertDescription className="wrap-anywhere whitespace-pre-wrap">
              {message.error}
            </AlertDescription>
          </Alert>
        )}
        {message.durationMs !== null && <Footer message={message} />}
      </MessageContent>
    </Message>
  )
})

function Footer({ message }: { message: AssistantMessage }) {
  const text = plainText(message)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    toast.add({ type: "success", title: "Copied" })
  }
  return (
    <div className="flex items-center gap-1 text-xs text-muted-foreground">
      {text && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Copy answer"
          onClick={() => void copy()}
        >
          <CopyIcon />
        </Button>
      )}
      <ClockIcon className="size-3" />
      {message.status === "interrupted" ? "Stopped after" : "Worked for"}{" "}
      {duration(message.durationMs ?? 0)}
    </div>
  )
}

function Permissions({ chatId }: { chatId: string | null }) {
  const request = useApp((state) =>
    chatId ? state.permissions[chatId]?.[0] : undefined
  )
  if (!request) return null
  return (
    <div className="pb-2">
      <RequestMenu key={request.requestId} request={request} />
    </div>
  )
}

function Welcome() {
  const project = useApp((state) => state.draftProject)
  const projects = useApp((state) => state.projects)
  const addProject = useApp((state) => state.addProject)
  const newChat = useApp((state) => state.newChat)
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyTitle>
          {project ? `Work on ${baseName(project)}` : "Start something new"}
        </EmptyTitle>
        <EmptyDescription>
          {project
            ? isRemote(project)
              ? `The agent works inside this folder on ${hostOf(project)}.`
              : "The agent works inside this folder."
            : "Open a folder, or just start typing. New files go to Documents, in the Vreno Code folder."}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        {projects.length === 0 ? (
          <Button variant="outline" onClick={() => void addProject()}>
            <FolderPlusIcon data-icon="inline-start" />
            Open folder
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>
              <FolderIcon data-icon="inline-start" />
              {project ? baseName(project) : "No folder"}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center" className="w-56">
              <DropdownMenuGroup>
                {projects.map((path) => (
                  <DropdownMenuItem key={path} onClick={() => newChat(path)}>
                    <FolderIcon />
                    <span className="truncate" title={path}>
                      {baseName(path)}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => newChat(null)}>
                  No folder
                </DropdownMenuItem>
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
        )}
      </EmptyContent>
    </Empty>
  )
}
