/**
 * Button in the prompt box that chooses where the agent works: this computer or one of the
 * saved SSH connections.
 */

import {
  ChevronDownIcon,
  PlusIcon,
  ServerIcon,
  SettingsIcon,
} from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { InputGroupButton } from "@/components/ui/input-group"
import { hostOf } from "@/lib/format"
import { projectOf, useApp } from "@/lib/store"

const LOCAL = "local"

export function SshPicker() {
  const project = useApp(projectOf)
  const hasStarted = useApp((state) => state.activeChatId !== null)
  const connections = useApp((state) => state.sshConnections)
  const openConnection = useApp((state) => state.openConnection)
  const leaveConnection = useApp((state) => state.leaveConnection)
  const openSettings = useApp((state) => state.openSettings)
  const host = hostOf(project ?? "")
  const matching = connections.filter((connection) => connection.host === host)
  const active =
    matching.find(({ path }) => project?.endsWith(path)) ?? matching[0]
  const value = host ? (active?.id ?? host) : LOCAL

  const pick = (id: string) => {
    if (id === value) return
    if (id === LOCAL) return leaveConnection()
    const connection = connections.find((entry) => entry.id === id)
    if (!connection) return
    if (connection.path) openConnection(connection)
    else useApp.setState({ editedConnection: connection })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <InputGroupButton
            variant={host ? "secondary" : "ghost"}
            title={
              host ? `The agent works on ${host}` : "Work on another computer"
            }
          />
        }
      >
        <ServerIcon data-icon="inline-start" />
        <span className="max-w-40 truncate">
          {host ? (active?.name ?? host) : "SSH"}
        </span>
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            {hasStarted ? "Opens a new chat on" : "The agent works on"}
          </DropdownMenuLabel>
          <DropdownMenuRadioGroup value={value} onValueChange={pick}>
            <DropdownMenuRadioItem value={LOCAL} closeOnClick>
              This computer
            </DropdownMenuRadioItem>
            {connections.map(({ id, name, host, path }) => (
              <DropdownMenuRadioItem key={id} value={id} closeOnClick>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {path || host}
                  </span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => useApp.setState({ editedConnection: "new" })}
          >
            <PlusIcon />
            Add connection
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("ssh")}>
            <SettingsIcon />
            Manage connections
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
