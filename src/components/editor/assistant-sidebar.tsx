/**
 * Right side of the code mode: AI chat, the files it changed and a web browser.
 */

import { useMemo } from "react"
import { HistoryIcon, SquarePenIcon } from "lucide-react"

import { FileRow } from "@/components/chat/activity"
import { ChatView } from "@/components/chat/chat-view"
import { BrowserPanel } from "@/components/panel/browser-panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { currentFolder, useApp } from "@/lib/store"
import { changedFiles } from "@/lib/transcript"
import type { EditorLayout, Message } from "@/lib/types"

const NO_MESSAGES: Message[] = []

export function AssistantSidebar() {
  const tab = useApp((state) => state.editorLayout.right)
  const update = useApp((state) => state.updateLayout)
  const newChat = useApp((state) => state.newChat)
  const folder = useApp(currentFolder)
  const messages = useApp(
    (state) => state.messages[state.activeChatId ?? ""] ?? NO_MESSAGES
  )
  const files = useMemo(() => changedFiles(messages), [messages])

  return (
    <Tabs
      value={tab}
      onValueChange={(right: EditorLayout["right"]) => update({ right })}
      className="h-full min-h-0 gap-0"
    >
      <div className="flex shrink-0 items-center gap-1 p-2">
        <TabsList className="flex-1">
          <TabsTrigger value="chat">Chat</TabsTrigger>
          <TabsTrigger value="changes">
            Changes
            {files.length > 0 && (
              <Badge variant="secondary" className="px-1.5">
                {files.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="browser">Browser</TabsTrigger>
        </TabsList>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="New chat"
          title="New chat"
          aria-keyshortcuts="Control+N"
          onClick={() => {
            newChat()
            update({ right: "chat" })
          }}
        >
          <SquarePenIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Earlier chats"
          title="Earlier chats"
          onClick={() => useApp.setState({ searchOpen: true })}
        >
          <HistoryIcon />
        </Button>
      </div>
      <TabsContent value="chat" className="flex min-h-0 flex-1 flex-col">
        <ChatView />
      </TabsContent>
      <TabsContent value="changes" className="min-h-0 flex-1 overflow-y-auto">
        {files.length === 0 ? (
          <p className="px-4 py-2 text-xs text-muted-foreground">
            Files the agent changes in this chat show up here. All changes of
            the project are under Git on the left.
          </p>
        ) : (
          <div className="px-2">
            <div
              data-surface="card"
              className="flex flex-col overflow-hidden py-1"
            >
              {files.map((file) => (
                <FileRow key={file.path} file={file} cwd={folder ?? ""} />
              ))}
            </div>
          </div>
        )}
      </TabsContent>
      <TabsContent value="browser" className="min-h-0 flex-1">
        <BrowserPanel />
      </TabsContent>
    </Tabs>
  )
}
