/**
 * Quick search over all chats.
 */

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { baseName } from "@/lib/format"
import { useApp } from "@/lib/store"

export function SearchDialog() {
  const open = useApp((state) => state.searchOpen)
  const chats = useApp((state) => state.chats)
  const openChat = useApp((state) => state.openChat)
  return (
    <CommandDialog
      open={open}
      onOpenChange={(searchOpen) => useApp.setState({ searchOpen })}
      title="Search chats"
      description="Find a chat by its name or folder"
    >
      <Command>
        <CommandInput placeholder="Search chats" />
        <CommandList>
          <CommandEmpty>No chats found.</CommandEmpty>
          <CommandGroup>
            {chats.map((chat) => (
              <CommandItem
                key={chat.id}
                value={chat.id}
                keywords={[chat.title, baseName(chat.cwd)]}
                onSelect={() => {
                  useApp.setState({ searchOpen: false })
                  void openChat(chat.id)
                }}
              >
                <span className="truncate">{chat.title}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                  {baseName(chat.cwd)}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
