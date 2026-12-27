/**
 * Overview sections for skills, MCP servers and plugins of the current agent. The full
 * lists stay collapsed. Only what the current chat has really used is always visible.
 */

import { useMemo } from "react"
import { ChevronRightIcon, SettingsIcon } from "lucide-react"

import { AgentLogos } from "@/components/providers/agent-logos"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  type ExtensionItem,
  isOwn,
  isShared,
  pluginItems,
  serverItems,
  serversFor,
  skillItems,
  usedIn,
  wasUsed,
} from "@/lib/extensions"
import { type SettingsSection, useApp, useSelection } from "@/lib/store"
import type { Message } from "@/lib/types"

const NO_MESSAGES: Message[] = []

interface Row extends ExtensionItem {
  title: string
  note?: string
}

export function ActiveExtensions() {
  const { providerId } = useSelection()
  const extensions = useApp((state) => state.extensions)
  const settings = useApp((state) => state.extensionSettings)
  const live = useApp((state) => state.mcp)
  const messages = useApp(
    (state) => state.messages[state.activeChatId ?? ""] ?? NO_MESSAGES
  )
  const used = useMemo(() => usedIn(messages), [messages])

  const lists = useMemo(() => {
    const isKnown = ({ agents }: ExtensionItem) =>
      providerId !== null && agents.includes(providerId)
    const allSkills = skillItems(extensions, settings).map((item): Row => ({
      ...item,
      title: item.description,
    }))
    const servers = serverItems(extensions, live, settings)
    return {
      allSkills,
      skills: settings.shareSkills
        ? allSkills
        : allSkills.filter((item) => isOwn(item) || isKnown(item)),
      servers: serversFor(servers, settings, providerId).map((item): Row => ({
        ...item,
        title: item.target || item.name,
        note:
          isShared(item, settings) && !isKnown(item)
            ? "shared"
            : item.statuses[0],
      })),
      plugins: pluginItems(extensions, settings)
        .filter(isKnown)
        .map((item): Row => ({ ...item, title: item.sources.join(", ") })),
    }
  }, [extensions, settings, live, providerId])

  return (
    <section className="flex flex-col gap-1 text-xs">
      <Group
        title="Skills"
        section="skills"
        rows={lists.skills}
        used={lists.allSkills.filter(({ name }) => wasUsed(used.skills, name))}
      />
      <Group
        title="MCP servers"
        section="servers"
        rows={lists.servers}
        used={lists.servers.filter(({ name }) => wasUsed(used.servers, name))}
      />
      <Group title="Plugins" section="plugins" rows={lists.plugins} used={[]} />
    </section>
  )
}

function Group({
  title,
  section,
  rows,
  used,
}: {
  title: string
  section: SettingsSection
  rows: Row[]
  used: Row[]
}) {
  const openSettings = useApp((state) => state.openSettings)
  const shown = new Set(used.map(({ key }) => key))
  const rest = rows.filter(({ key }) => !shown.has(key))
  return (
    <Collapsible>
      <div className="flex items-center gap-1">
        <CollapsibleTrigger className="group/section flex flex-1 items-center gap-1.5 rounded-sm py-1 text-left text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronRightIcon className="size-3 transition-transform group-aria-expanded/section:rotate-90" />
          {title}
          <span className="tabular-nums">{rows.length}</span>
        </CollapsibleTrigger>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Manage ${title}`}
          onClick={() => openSettings(section)}
        >
          <SettingsIcon />
        </Button>
      </div>
      {used.length > 0 && (
        <ul
          aria-label={`${title} used in this chat`}
          className="flex flex-col gap-1.5 py-1 pl-4.5"
        >
          {used.map((row) => (
            <ExtensionRow key={row.key} row={{ ...row, note: "used" }} />
          ))}
        </ul>
      )}
      <CollapsibleContent>
        <ul className="flex flex-col gap-1.5 py-1 pl-4.5 text-muted-foreground">
          {rest.map((row) => (
            <ExtensionRow key={row.key} row={row} />
          ))}
          {rows.length === 0 && <li>None for this agent</li>}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}

function ExtensionRow({ row }: { row: Row }) {
  return (
    <li title={row.title} className="flex items-center gap-2">
      <span className="flex-1 truncate">{row.name}</span>
      {row.note && (
        <span className="shrink-0 text-muted-foreground">{row.note}</span>
      )}
      <AgentLogos ids={row.agents} className="size-3.5" />
    </li>
  )
}
