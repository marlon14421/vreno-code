/**
 * Searchable list of every supported agent. Shows which ones were found on this computer
 * and lets the user switch them on or off, sign in or open the install page.
 */

import { useState } from "react"
import {
  ArrowLeftRightIcon,
  ExternalLinkIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  SquarePenIcon,
} from "lucide-react"

import { AccountBadge } from "@/components/providers/account-badge"
import { ProviderIcon } from "@/components/providers/provider-icon"
import { Button } from "@/components/ui/button"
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
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { backend } from "@/lib/api"
import { useApp } from "@/lib/store"
import { count } from "@/lib/transcript"
import type { ProviderInfo } from "@/lib/types"

export function ProviderList() {
  const providers = useApp((state) => state.providers)
  const refresh = useApp((state) => state.refreshProviders)
  const [query, setQuery] = useState("")
  const matches = providers.filter(({ name, vendor }) =>
    `${name} ${vendor}`.toLowerCase().includes(query.trim().toLowerCase())
  )
  const custom = matches.filter((provider) => provider.custom)
  const found = matches.filter(({ path, custom: own }) => path && !own)
  const missing = matches.filter(({ path }) => !path)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex gap-2">
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search providers"
            aria-label="Search providers"
          />
        </InputGroup>
        <Button variant="outline" onClick={() => void refresh()}>
          <RefreshCwIcon data-icon="inline-start" />
          Scan again
        </Button>
        <Button onClick={() => useApp.setState({ editedProvider: "new" })}>
          <PlusIcon data-icon="inline-start" />
          Add
        </Button>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-4 pr-3">
          <Section title="Your providers" providers={custom} />
          <Section title="Found on this computer" providers={found} />
          <Section title="Not installed" providers={missing} />
          {matches.length === 0 && (
            <p className="py-8 text-center text-muted-foreground">
              No provider matches “{query}”.
            </p>
          )}
        </div>
      </ScrollArea>
    </div>
  )
}

function Section({
  title,
  providers,
}: {
  title: string
  providers: ProviderInfo[]
}) {
  if (providers.length === 0) return null
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <ItemGroup className="gap-1">
        {providers.map((provider) => (
          <ProviderRow key={provider.id} provider={provider} />
        ))}
      </ItemGroup>
    </section>
  )
}

function ProviderRow({ provider }: { provider: ProviderInfo }) {
  const status = useApp((state) => state.status[provider.id])
  const enabled = useApp(
    (state) => !state.disabledProviders.includes(provider.id)
  )
  const models = useApp(
    (state) => state.catalogs[provider.id]?.models.length ?? 0
  )
  const toggle = useApp((state) => state.toggleProvider)
  const failed = enabled && status?.state === "error"
  const syncing = useApp((state) => state.syncing[provider.id] ?? false)
  const syncChats = useApp((state) => state.syncChats)
  const custom = useApp((state) =>
    state.customProviders.find(({ id }) => id === provider.id)
  )

  const signIn = () =>
    backend.openLogin(provider.id).catch((error) =>
      toast.add({
        type: "error",
        title: "Sign-in could not be opened",
        description: String(error),
      })
    )

  return (
    <Item variant="muted" size="sm">
      <ItemMedia>
        <ProviderIcon id={provider.id} className="size-7 text-xs" />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>
          {provider.name}
          {provider.path && enabled && <AccountBadge id={provider.id} />}
        </ItemTitle>
        <ItemDescription className="line-clamp-2">
          {!provider.path ? (
            `By ${provider.vendor}`
          ) : !enabled ? (
            "Turned off"
          ) : status?.state === "ready" ? (
            <span className="text-success">
              Connected · {count(models, "model")}
            </span>
          ) : status?.state === "error" ? (
            <span className="text-destructive">{status.error}</span>
          ) : (
            "Connecting…"
          )}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        {failed && (
          <>
            <Button size="sm" onClick={() => void signIn()}>
              Sign in
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void useApp.getState().probe(provider.id)}
            >
              Retry
            </Button>
          </>
        )}
        {custom && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => useApp.setState({ editedProvider: custom })}
          >
            <SquarePenIcon data-icon="inline-start" />
            Edit
          </Button>
        )}
        {!custom && enabled && status?.state === "ready" && (
          <Button
            size="sm"
            variant="outline"
            disabled={syncing}
            title="Bring the chats of this agent into the sidebar"
            onClick={() => void syncChats(provider.id)}
          >
            {syncing ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <ArrowLeftRightIcon data-icon="inline-start" />
            )}
            Sync chats
          </Button>
        )}
        {provider.path ? (
          <Switch
            checked={enabled}
            onCheckedChange={(checked) => toggle(provider.id, checked)}
            aria-label={`Use ${provider.name}`}
          />
        ) : (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void backend.openUrl(provider.website)}
          >
            Get it
            <ExternalLinkIcon data-icon="inline-end" />
          </Button>
        )}
      </ItemActions>
    </Item>
  )
}
