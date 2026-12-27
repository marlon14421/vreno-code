/**
 * Installs plugins for Claude Code and Codex from the marketplaces they know, and adds new
 * marketplaces. The agents' own programs do the work.
 */

import { useCallback, useDeferredValue, useEffect, useState } from "react"
import { SearchIcon } from "lucide-react"

import { AgentLogos } from "@/components/providers/agent-logos"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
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
import { toast } from "@/components/ui/toast"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { backend } from "@/lib/api"
import { useApp } from "@/lib/store"
import type { PluginOffer } from "@/lib/types"

const PLUGIN_AGENTS = ["claude", "codex"]
const PAGE = 50

export function usePluginAgents() {
  const providers = useApp((state) => state.providers)
  return providers.filter(({ id, path }) => path && PLUGIN_AGENTS.includes(id))
}

export function PluginDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(36rem,85vh)] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Add plugins</DialogTitle>
          <DialogDescription>
            A plugin is installed in the agent itself, so it also works outside
            this app. Only install plugins you trust.
          </DialogDescription>
        </DialogHeader>
        <Offers />
      </DialogContent>
    </Dialog>
  )
}

function Offers() {
  const agents = usePluginAgents()
  const refresh = useApp((state) => state.refreshExtensions)
  const [picked, setPicked] = useState<string | null>(null)
  const [offers, setOffers] = useState<PluginOffer[] | null>(null)
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(PAGE)
  const [source, setSource] = useState("")
  const [busy, setBusy] = useState<string | null>(null)
  const agent = picked ?? agents[0]?.id
  const search = useDeferredValue(query).trim().toLowerCase()

  const load = useCallback(async () => {
    try {
      setOffers(await backend.listPlugins())
    } catch {
      setOffers([])
    }
  }, [])

  useEffect(() => {
    void backend.listPlugins().then(setOffers, () => setOffers([]))
  }, [])

  const change = async (
    action: "install" | "addMarketplace",
    target: string
  ) => {
    setBusy(target)
    try {
      await backend.changePlugin(agent, action, target)
      await Promise.all([load(), refresh()])
      if (action === "addMarketplace") setSource("")
      toast.add({
        type: "success",
        title:
          action === "install"
            ? `${target.split("@")[0]} was installed`
            : "The marketplace was added",
        description: action === "install" ? "New chats can use it." : undefined,
      })
    } catch (error) {
      toast.add({
        type: "error",
        title: "That did not work",
        description: String(error),
      })
    } finally {
      setBusy(null)
    }
  }

  if (!agent) {
    return (
      <p className="py-6 text-center text-muted-foreground">
        Plugins need Claude Code or Codex.
      </p>
    )
  }

  const found = (offers ?? []).filter(
    (offer) =>
      offer.agent === agent &&
      `${offer.name} ${offer.description} ${offer.marketplace}`
        .toLowerCase()
        .includes(search)
  )

  return (
    <>
      <div className="flex gap-2">
        <InputGroup>
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            autoFocus
            value={query}
            aria-label="Search plugins"
            placeholder="Search plugins"
            onChange={(event) => {
              setQuery(event.target.value)
              setLimit(PAGE)
            }}
          />
        </InputGroup>
        {agents.length > 1 && (
          <ToggleGroup
            variant="outline"
            spacing={0}
            aria-label="Agent"
            value={[agent]}
            onValueChange={([next]) => next && setPicked(next)}
          >
            {agents.map(({ id, name }) => (
              <ToggleGroupItem key={id} value={id} aria-label={name}>
                <AgentLogos ids={[id]} />
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </div>
      <div className="-mx-4 min-h-0 flex-1 overflow-y-auto px-4">
        {offers === null && <Spinner className="mx-auto my-6" />}
        <ItemGroup className="gap-1">
          {found.slice(0, limit).map((offer) => (
            <Item key={offer.id} variant="muted" size="sm">
              <ItemContent className="min-w-0">
                <ItemTitle className="wrap-anywhere">
                  {offer.name}
                  <Badge variant="outline">{offer.marketplace}</Badge>
                </ItemTitle>
                <ItemDescription title={offer.description}>
                  {offer.description || "No description"}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={offer.installed || busy !== null}
                  onClick={() => void change("install", offer.id)}
                >
                  {busy === offer.id && <Spinner data-icon="inline-start" />}
                  {offer.installed ? "Installed" : "Install"}
                </Button>
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
        {found.length > limit && (
          <Button
            variant="outline"
            className="mt-2 w-full"
            onClick={() => setLimit(limit + PAGE)}
          >
            Show more
          </Button>
        )}
        {offers && found.length === 0 && (
          <p className="py-6 text-center text-muted-foreground">
            {search
              ? "Nothing matches your search."
              : "This agent has no marketplace yet. Add one below."}
          </p>
        )}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (source.trim() && !busy) {
            void change("addMarketplace", source.trim())
          }
        }}
      >
        <Input
          value={source}
          spellCheck={false}
          aria-label="New marketplace"
          placeholder="Marketplace: owner/repository or address"
          onChange={(event) => setSource(event.target.value)}
        />
        <Button
          type="submit"
          variant="outline"
          disabled={!source.trim() || busy !== null}
        >
          {busy !== null && busy === source.trim() && (
            <Spinner data-icon="inline-start" />
          )}
          Add marketplace
        </Button>
      </form>
    </>
  )
}
