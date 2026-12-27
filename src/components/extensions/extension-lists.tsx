/**
 * Settings pages for skills, MCP servers and plugins. Every extension appears once with
 * the logos of all its agents. Switches only affect chats in this app. Skills and servers
 * added here belong to the app, while plugins are installed in the agents themselves.
 */

import { useDeferredValue, useMemo, useState } from "react"
import {
  FolderOpenIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
} from "lucide-react"

import {
  PluginDialog,
  usePluginAgents,
} from "@/components/extensions/plugin-dialog"
import {
  checkServer,
  ServerDialog,
} from "@/components/extensions/server-dialog"
import { SkillDialog } from "@/components/extensions/skill-dialog"
import { AgentLogos } from "@/components/providers/agent-logos"
import { RemoveButton } from "@/components/shell/remove-button"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { backend } from "@/lib/api"
import {
  canSwitch,
  canSwitchServer,
  type ExtensionItem,
  isOwn,
  OWN,
  pluginItems,
  type PluginItem,
  serverItems,
  type ServerItem,
  skillItems,
  type SkillItem,
} from "@/lib/extensions"
import { type SwitchList, useApp } from "@/lib/store"
import type { ServerDefinition } from "@/lib/types"

const PAGE = 60

function List<T extends ExtensionItem>({
  label,
  hint,
  sharing,
  items,
  textOf,
  onAdd,
  onRefresh,
  children,
}: {
  label: string
  hint: string
  sharing?: "shareSkills" | "shareServers"
  items: T[]
  textOf: (item: T) => string
  onAdd: () => void
  onRefresh?: () => Promise<unknown>
  children: (item: T) => React.ReactNode
}) {
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(PAGE)
  const search = useDeferredValue(query).trim().toLowerCase()
  const matching = items.filter((item) =>
    `${item.name} ${textOf(item)}`.toLowerCase().includes(search)
  )
  const found = [
    ...matching.filter(isOwn),
    ...matching.filter((item) => !isOwn(item)),
  ]
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground">{hint}</p>
      {sharing && <SharingSwitch name={sharing} label={label} />}
      <div className="flex gap-2">
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${items.length} ${label}`}
            aria-label={`Search ${label}`}
          />
        </InputGroup>
        <RefreshButton label={label} onRefresh={onRefresh} />
        <Button onClick={onAdd}>
          <PlusIcon data-icon="inline-start" />
          Add
        </Button>
      </div>
      <ItemGroup className="gap-1">
        {found.slice(0, limit).map(children)}
      </ItemGroup>
      {found.length === 0 && (
        <p className="py-6 text-center text-muted-foreground">
          {items.length ? "Nothing matches your search." : `No ${label} found.`}
        </p>
      )}
      {found.length > limit && (
        <Button variant="outline" onClick={() => setLimit(limit + PAGE)}>
          Show more
        </Button>
      )}
    </div>
  )
}

function RefreshButton({
  label,
  onRefresh,
}: {
  label: string
  onRefresh?: () => Promise<unknown>
}) {
  const refresh = useApp((state) => state.refreshExtensions)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      await onRefresh?.()
      toast.add({ type: "success", title: `The ${label} are up to date` })
    } catch (error) {
      toast.add({
        type: "error",
        title: `Not all ${label} could be refreshed`,
        description: String(error),
      })
    } finally {
      await refresh().catch(() => undefined)
      setBusy(false)
    }
  }
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label={`Refresh ${label}`}
      title={`Refresh ${label}`}
      disabled={busy}
      onClick={() => void run()}
    >
      {busy ? <Spinner /> : <RefreshCwIcon />}
    </Button>
  )
}

function SharingSwitch({
  name,
  label,
}: {
  name: "shareSkills" | "shareServers"
  label: string
}) {
  const checked = useApp((state) => state.extensionSettings[name])
  const update = useApp((state) => state.updateSharing)
  return (
    <Field orientation="horizontal">
      <FieldLabel htmlFor={name}>
        Use all {label} with every provider
      </FieldLabel>
      <Switch
        id={name}
        checked={checked}
        onCheckedChange={(on) => update({ [name]: on })}
      />
    </Field>
  )
}

function useSwitch(list: SwitchList, key: string) {
  const listed = useApp((state) => state.extensionSettings[list].includes(key))
  const toggle = useApp((state) => state.toggleExtension)
  return [listed, () => toggle(list, key)] as const
}

function Row({
  item,
  badge,
  descriptions,
  children,
}: {
  item: ExtensionItem
  badge?: string
  descriptions: (string | false | null)[]
  children: React.ReactNode
}) {
  return (
    <Item variant="muted" size="sm">
      <ItemContent className="min-w-0">
        <ItemTitle className="wrap-anywhere">
          {item.name}
          <AgentLogos ids={item.agents} />
          {badge && <Badge variant="outline">{badge}</Badge>}
        </ItemTitle>
        {descriptions.map(
          (text) =>
            text && (
              <ItemDescription key={text} className="line-clamp-2" title={text}>
                {text}
              </ItemDescription>
            )
        )}
      </ItemContent>
      <ItemActions>{children}</ItemActions>
    </Item>
  )
}

export function SkillList() {
  const extensions = useApp((state) => state.extensions)
  const [adding, setAdding] = useState(false)
  const items = useMemo(() => skillItems(extensions), [extensions])
  return (
    <>
      <List
        label="skills"
        sharing="shareSkills"
        hint="Found in the folders of all your agents. Type / in a chat to pick one yourself."
        items={items}
        textOf={({ description }) => description}
        onAdd={() => setAdding(true)}
      >
        {(item) => <SkillRow key={item.key} item={item} />}
      </List>
      <SkillDialog open={adding} onOpenChange={setAdding} />
    </>
  )
}

function SkillRow({ item }: { item: SkillItem }) {
  const [off, toggle] = useSwitch("disabledSkills", item.key)
  const refresh = useApp((state) => state.refreshExtensions)
  const added = item.copies.find((copy) => isOwn(copy) && !copy.project)
  const note = item.copies.some(({ plugin }) => plugin)
    ? "Blocked. Turn off its plugin to remove it completely."
    : !canSwitch(item.agents) &&
      "Hidden here. Some of its agents may still use it."
  return (
    <Row
      item={item}
      badge={item.copies.some(({ project }) => project) ? "Project" : undefined}
      descriptions={[item.description || "No description", off && note]}
    >
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Show ${item.name} in the file manager`}
        onClick={() => void backend.reveal(item.copies[0].path)}
      >
        <FolderOpenIcon />
      </Button>
      {added && (
        <RemoveButton
          name={item.name}
          description="Its folder in Vreno Code is deleted. Copies in your agents stay."
          onRemove={async () => {
            await backend.removeSkill(added.path)
            await refresh()
          }}
        />
      )}
      <Switch
        checked={!off}
        onCheckedChange={toggle}
        aria-label={`Use ${item.name}`}
      />
    </Row>
  )
}

export function ServerList() {
  const extensions = useApp((state) => state.extensions)
  const live = useApp((state) => state.mcp)
  const refreshProviders = useApp((state) => state.refreshProviders)
  const [edited, setEdited] = useState<ServerDefinition | "new" | null>(null)
  const items = useMemo(() => serverItems(extensions, live), [extensions, live])
  return (
    <>
      <List
        label="MCP servers"
        sharing="shareServers"
        hint="Sharing starts a server for every provider and passes on its access data on this computer."
        items={items}
        textOf={({ target }) => target}
        onAdd={() => setEdited("new")}
        onRefresh={refreshProviders}
      >
        {(item) => <ServerRow key={item.key} item={item} onEdit={setEdited} />}
      </List>
      <ServerDialog
        key={edited === null || edited === "new" ? "new" : edited.name}
        server={edited}
        onClose={() => setEdited(null)}
      />
    </>
  )
}

function OwnServerActions({
  name,
  onEdit,
}: {
  name: string
  onEdit: (server: ServerDefinition) => void
}) {
  const refresh = useApp((state) => state.refreshExtensions)
  const [busy, setBusy] = useState(false)
  const edit = async () => {
    const servers = await backend.listServers()
    const server = servers.find((entry) => entry.name === name)
    if (server) onEdit(server)
  }
  const check = async () => {
    setBusy(true)
    await checkServer(name)
    setBusy(false)
  }
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={() => void check()}
      >
        {busy && <Spinner data-icon="inline-start" />}
        Check
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Edit ${name}`}
        onClick={() => void edit()}
      >
        <PencilIcon />
      </Button>
      <RemoveButton
        name={name}
        description="The server and its saved values are deleted from Vreno Code."
        onRemove={async () => {
          await backend.removeServer(name)
          await refresh()
        }}
      />
    </>
  )
}

function ServerRow({
  item,
  onEdit,
}: {
  item: ServerItem
  onEdit: (server: ServerDefinition) => void
}) {
  const added = item.configured.find(({ agent }) => agent === OWN)
  const [off, toggle] = useSwitch("disabledServers", item.key)
  const [isPrivate, toggleShared] = useSwitch("privateServers", item.key)
  const sharing = useApp((state) => state.extensionSettings.shareServers)
  const details = [item.target, ...item.statuses].filter(Boolean).join(" · ")
  return (
    <Row item={item} descriptions={[details || "Starts with the chat"]}>
      {added && <OwnServerActions name={added.name} onEdit={onEdit} />}
      {sharing && !added && item.configured.length > 0 && (
        <Button
          variant={isPrivate ? "outline" : "secondary"}
          size="sm"
          aria-pressed={!isPrivate}
          disabled={off}
          onClick={toggleShared}
        >
          {isPrivate ? "Share" : "Shared"}
        </Button>
      )}
      {canSwitchServer(item) ? (
        <Switch
          checked={!off}
          onCheckedChange={toggle}
          aria-label={`Use ${item.name}`}
        />
      ) : (
        <Badge variant="outline">Set in agent</Badge>
      )}
    </Row>
  )
}

export function PluginList() {
  const extensions = useApp((state) => state.extensions)
  const agents = usePluginAgents()
  const [adding, setAdding] = useState(false)
  const items = useMemo(() => pluginItems(extensions), [extensions])
  const update = async () => {
    const results = await Promise.allSettled(
      agents.map(({ id }) => backend.changePlugin(id, "update", ""))
    )
    const failed = results.find(({ status }) => status === "rejected")
    if (failed?.status === "rejected") throw failed.reason
  }
  return (
    <>
      <List
        label="plugins"
        hint="Plugins turned on in your agents. Turning one off here also turns off its skills and servers in this app. Refresh also updates the marketplaces."
        items={items}
        textOf={({ sources }) => sources.join(" ")}
        onAdd={() => setAdding(true)}
        onRefresh={update}
      >
        {(item) => <PluginRow key={item.key} item={item} />}
      </List>
      <PluginDialog open={adding} onOpenChange={setAdding} />
    </>
  )
}

function PluginRow({ item }: { item: PluginItem }) {
  const [off, toggle] = useSwitch("disabledPlugins", item.key)
  const refresh = useApp((state) => state.refreshExtensions)
  const providers = useApp((state) => state.providers)
  const names = item.agents
    .map((id) => providers.find((provider) => provider.id === id)?.name ?? id)
    .join(" and ")
  return (
    <Row item={item} descriptions={[`From ${item.sources.join(", ")}`]}>
      <RemoveButton
        name={item.name}
        description={`It is uninstalled from ${names} and is then also gone outside this app.`}
        onRemove={async () => {
          try {
            for (const { agent, id } of item.copies) {
              await backend.changePlugin(agent, "remove", id)
            }
          } finally {
            await refresh()
          }
        }}
      />
      <Switch
        checked={!off}
        onCheckedChange={toggle}
        aria-label={`Use ${item.name}`}
      />
    </Row>
  )
}
