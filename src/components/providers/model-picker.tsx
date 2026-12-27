/**
 * Two-pane model picker: agents on the left, their models on the right. Typing searches
 * the models of all connected agents at once.
 */

import { useState } from "react"
import { ChevronDownIcon, PlusIcon } from "lucide-react"

import { AutoPanel } from "@/components/providers/auto-panel"
import { ModelIcon } from "@/components/providers/model-icon"
import { ProviderIcon } from "@/components/providers/provider-icon"
import { Button } from "@/components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command"
import { InputGroupButton } from "@/components/ui/input-group"
import { Kbd } from "@/components/ui/kbd"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { AUTO } from "@/lib/auto"
import { tokens } from "@/lib/format"
import { isUsable, useApp, useSelection } from "@/lib/store"
import { cn } from "@/lib/utils"

export function ModelPicker() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [shown, setShown] = useState<string | null>(null)
  const { providerId, config } = useSelection()
  const allProviders = useApp((state) => state.providers)
  const status = useApp((state) => state.status)
  const disabledProviders = useApp((state) => state.disabledProviders)
  const catalogs = useApp((state) => state.catalogs)
  const select = useApp((state) => state.select)
  const several = useApp((state) => state.routing.several)

  const providers = allProviders.filter(
    ({ id }) =>
      isUsable({ status, disabledProviders }, id) && catalogs[id]?.models.length
  )
  const showsAuto = !query && (shown ?? providerId) === AUTO
  const visible = showsAuto
    ? undefined
    : (providers.find(({ id }) => id === (shown ?? providerId)) ?? providers[0])
  const groups = query.trim() ? providers : visible ? [visible] : []
  const current = catalogs[providerId ?? ""]?.models.find(
    ({ id }) => id === config.model
  )

  const cycle = (step: number) => {
    const index = providers.findIndex(({ id }) => id === visible?.id)
    setShown(
      providers.at((index + step + providers.length) % providers.length)?.id ??
        null
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setQuery("")
        setShown(null)
      }}
    >
      <PopoverTrigger
        render={<InputGroupButton className="min-w-0 text-foreground" />}
      >
        {providerId &&
          (current ? (
            <ModelIcon
              model={`${current.id} ${current.name}`}
              providerId={providerId}
            />
          ) : (
            <ProviderIcon id={providerId} />
          ))}
        <span className="max-w-44 truncate">
          {providerId === AUTO
            ? several
              ? "Auto · several"
              : "Auto"
            : (current?.name ?? "Choose a model")}
        </span>
        <ChevronDownIcon data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        className="w-[min(40rem,calc(100vw-2rem))] gap-0 overflow-hidden p-0"
      >
        <PopoverTitle className="sr-only">Choose a model</PopoverTitle>
        <div className="flex h-104">
          <div className="flex w-48 shrink-0 flex-col gap-1 overflow-y-auto border-r p-2">
            <Button
              variant="ghost"
              size="sm"
              className={cn("justify-start", showsAuto && "bg-muted")}
              onClick={() => {
                setQuery("")
                setShown(AUTO)
              }}
            >
              <ProviderIcon id={AUTO} />
              <span className="flex-1 text-left">Auto</span>
            </Button>
            <p className="px-2 pt-2 pb-1 text-xs text-muted-foreground">
              Agents
            </p>
            {providers.map(({ id, name }) => (
              <Button
                key={id}
                variant="ghost"
                size="sm"
                className={cn(
                  "justify-start",
                  id === visible?.id && !query && "bg-muted"
                )}
                onClick={() => {
                  setQuery("")
                  setShown(id)
                }}
              >
                <ProviderIcon id={id} />
                <span className="flex-1 truncate text-left">{name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {catalogs[id].models.length}
                </span>
              </Button>
            ))}
            <Button
              variant="ghost"
              size="sm"
              className="mt-auto justify-start text-muted-foreground"
              onClick={() => {
                setOpen(false)
                useApp.setState({ providersOpen: true })
              }}
            >
              <PlusIcon data-icon="inline-start" />
              Connect more
            </Button>
          </div>
          {showsAuto ? (
            <AutoPanel onClose={() => setOpen(false)} />
          ) : (
            <Command
              key={query ? "search" : visible?.id}
              className="min-w-0 flex-1 rounded-none!"
              onKeyDown={(event) => {
                if (event.key !== "Tab" || providers.length < 2) return
                event.preventDefault()
                setQuery("")
                cycle(event.shiftKey ? -1 : 1)
              }}
            >
              <CommandInput
                autoFocus
                value={query}
                onValueChange={setQuery}
                placeholder="Search models"
              />
              <CommandList className="max-h-none flex-1">
                <CommandEmpty>No models found.</CommandEmpty>
                {groups.map(({ id, name }) => (
                  <CommandGroup key={id} heading={name}>
                    {catalogs[id].models.map((model) => (
                      <CommandItem
                        key={model.id}
                        value={`${id}/${model.id}`}
                        keywords={[name, model.name]}
                        data-checked={
                          id === providerId && model.id === config.model
                        }
                        onSelect={() => {
                          select(id, model)
                          setOpen(false)
                        }}
                      >
                        <ModelIcon
                          model={`${model.id} ${model.name}`}
                          providerId={id}
                        />
                        <span className="flex-1 truncate" title={model.name}>
                          {model.name}
                        </span>
                        {model.contextWindow && (
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {tokens(model.contextWindow)}
                          </span>
                        )}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                ))}
              </CommandList>
              <div className="flex gap-3 px-2 py-1.5 text-xs text-muted-foreground">
                <span>
                  <Kbd>↑↓</Kbd> Select
                </span>
                <span>
                  <Kbd>Enter</Kbd> Use
                </span>
                <span>
                  <Kbd>Tab</Kbd> Next agent
                </span>
              </div>
            </Command>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
