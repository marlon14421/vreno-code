/**
 * Adds or edits a custom provider: address, API key and its models. Models can be loaded
 * from the server or entered by hand, and changed at any time.
 */

import { useDeferredValue, useEffect, useState } from "react"
import { PlusIcon, Trash2Icon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { backend } from "@/lib/api"
import { tokens } from "@/lib/format"
import { useApp } from "@/lib/store"
import type { CustomProvider, Model } from "@/lib/types"

const PRESETS = [
  { value: "", label: "Other server" },
  { value: "https://api.openai.com/v1", label: "OpenAI" },
  { value: "https://api.anthropic.com/v1", label: "Anthropic" },
  { value: "https://openrouter.ai/api/v1", label: "OpenRouter" },
  { value: "https://api.z.ai/api/paas/v4", label: "Z.ai (GLM)" },
  { value: "https://api.deepseek.com/v1", label: "DeepSeek" },
  { value: "https://api.groq.com/openai/v1", label: "Groq" },
  { value: "http://localhost:11434/v1", label: "Ollama" },
  { value: "http://localhost:1234/v1", label: "LM Studio" },
]

const EFFORTS = ["low", "medium", "high"]

const emptyModel = (): Model => ({
  id: "",
  name: "",
  description: null,
  efforts: [],
  defaultEffort: null,
  contextWindow: null,
  isDefault: false,
})

export function CustomProviderDialog() {
  const edited = useApp((state) => state.editedProvider)
  const close = () => useApp.setState({ editedProvider: null })
  return (
    <Dialog open={edited !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-2xl">
        {edited && (
          <ProviderForm
            key={edited === "new" ? "new" : edited.id}
            provider={edited === "new" ? null : edited}
            onClose={close}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ProviderForm({
  provider,
  onClose,
}: {
  provider: CustomProvider | null
  onClose: () => void
}) {
  const save = useApp((state) => state.saveCustomProvider)
  const remove = useApp((state) => state.deleteCustomProvider)
  const [id] = useState(
    () => provider?.id ?? `custom-${crypto.randomUUID().slice(0, 8)}`
  )
  const [name, setName] = useState(provider?.name ?? "")
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? "")
  const [key, setKey] = useState("")
  const [hasKey, setHasKey] = useState(false)
  const [models, setModels] = useState<Model[]>(provider?.models ?? [])
  const [available, setAvailable] = useState<Model[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (provider) void backend.hasApiKey(provider.id).then(setHasKey)
  }, [provider])

  const named = models.filter((model) => model.id.trim())
  const canSave = name.trim() && baseUrl.trim() && named.length > 0

  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try {
      await work()
    } catch (reason) {
      setError(String(reason))
    } finally {
      setBusy(false)
    }
  }

  const fetchModels = () =>
    run(async () => {
      const found = await backend.fetchModels({ id, baseUrl }, key || null)
      setBaseUrl(found.baseUrl)
      setAvailable(found.models)
      if (models.length === 0 && found.models.length <= 12) {
        setModels(found.models)
      }
    })

  const submit = () =>
    run(async () => {
      if (key) await backend.saveApiKey(id, key)
      save({
        id,
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        models: named.map((model, index) => ({
          ...model,
          id: model.id.trim(),
          name: model.name.trim() || model.id.trim(),
          isDefault: index === 0,
        })),
      })
      onClose()
    })

  return (
    <>
      <DialogHeader>
        <DialogTitle>
          {provider ? `Edit ${provider.name}` : "Add provider"}
        </DialogTitle>
        <DialogDescription>
          Works with every server that has an OpenAI compatible interface. The
          built-in agent brings the tools, skills and MCP servers.
        </DialogDescription>
      </DialogHeader>
      <div className="-mx-4 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-1">
        <FieldGroup className="gap-4">
          {!provider && (
            <Field>
              <FieldLabel htmlFor="preset">Service</FieldLabel>
              <Select
                items={PRESETS}
                value={
                  PRESETS.some(({ value }) => value === baseUrl) ? baseUrl : ""
                }
                onValueChange={(value) => {
                  const preset = PRESETS.find((entry) => entry.value === value)
                  setBaseUrl(value ?? "")
                  if (preset?.value) setName(preset.label)
                  setAvailable(null)
                }}
              >
                <SelectTrigger id="preset">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {PRESETS.map(({ value, label }) => (
                      <SelectItem key={label} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input
              id="name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="base-url">Base URL</FieldLabel>
            <Input
              id="base-url"
              value={baseUrl}
              spellCheck={false}
              placeholder="https://api.example.com/v1"
              onChange={(event) => setBaseUrl(event.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="api-key">API key</FieldLabel>
            <Input
              id="api-key"
              type="password"
              autoComplete="off"
              value={key}
              placeholder={
                hasKey ? "Saved. Enter a new key to replace it" : "Optional"
              }
              onChange={(event) => setKey(event.target.value)}
            />
            <FieldDescription>
              Stays on this computer, in the credential store of your system.
            </FieldDescription>
          </Field>
        </FieldGroup>
        <section className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <h3 className="flex-1 text-sm font-medium">
              Models{" "}
              <span className="text-muted-foreground">{named.length}</span>
            </h3>
            <Button
              variant="outline"
              size="sm"
              disabled={!baseUrl.trim() || busy}
              onClick={() => void fetchModels()}
            >
              {busy && <Spinner data-icon="inline-start" />}
              Load from server
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setModels([...models, emptyModel()])}
            >
              <PlusIcon data-icon="inline-start" />
              Add by hand
            </Button>
          </div>
          {available && (
            <AvailableModels
              models={available}
              chosen={new Set(models.map((model) => model.id))}
              onAdd={(added) => setModels([...models, ...added])}
            />
          )}
          {models.map((model, index) => (
            <ModelRow
              key={index}
              model={model}
              onChange={(changed) =>
                setModels(
                  models.map((entry, position) =>
                    position === index ? changed : entry
                  )
                )
              }
              onRemove={() =>
                setModels(models.filter((_, position) => position !== index))
              }
            />
          ))}
          {models.length === 0 && !available && (
            <p className="text-sm text-muted-foreground">
              Load the models from the server, or add one by hand.
            </p>
          )}
        </section>
      </div>
      {error && <FieldError className="wrap-anywhere">{error}</FieldError>}
      <DialogFooter>
        {provider && (
          <Button
            variant={confirming ? "destructive" : "ghost"}
            className="sm:mr-auto"
            disabled={busy}
            onClick={() => {
              if (!confirming) return setConfirming(true)
              void run(async () => {
                await remove(provider.id)
                onClose()
              })
            }}
          >
            {confirming ? "Really delete" : "Delete"}
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!canSave || busy} onClick={() => void submit()}>
          Save
        </Button>
      </DialogFooter>
    </>
  )
}

function AvailableModels({
  models,
  chosen,
  onAdd,
}: {
  models: Model[]
  chosen: Set<string>
  onAdd: (models: Model[]) => void
}) {
  const [query, setQuery] = useState("")
  const search = useDeferredValue(query).trim().toLowerCase()
  const open = models.filter(
    ({ id, name }) =>
      !chosen.has(id) && `${id} ${name}`.toLowerCase().includes(search)
  )
  return (
    <div className="flex flex-col rounded-lg border">
      <div className="flex gap-2 border-b p-2">
        <Input
          value={query}
          aria-label="Search loaded models"
          placeholder={`Search ${models.length} models`}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button
          variant="outline"
          disabled={open.length === 0}
          onClick={() => onAdd(open)}
        >
          Add all
        </Button>
      </div>
      <div className="max-h-44 overflow-y-auto p-1">
        {open.slice(0, 200).map((model) => (
          <Button
            key={model.id}
            variant="ghost"
            size="sm"
            className="w-full justify-start font-normal"
            onClick={() => onAdd([model])}
          >
            <PlusIcon data-icon="inline-start" />
            <span className="flex-1 truncate text-left">{model.name}</span>
            {model.contextWindow && (
              <span className="text-xs text-muted-foreground">
                {tokens(model.contextWindow)}
              </span>
            )}
          </Button>
        ))}
        {open.length === 0 && (
          <p className="p-2 text-sm text-muted-foreground">
            {search ? "Nothing found." : "All models are added."}
          </p>
        )}
      </div>
    </div>
  )
}

function ModelRow({
  model,
  onChange,
  onRemove,
}: {
  model: Model
  onChange: (model: Model) => void
  onRemove: () => void
}) {
  return (
    <div className="grid grid-cols-[1fr_1fr_6.5rem_auto_auto] items-center gap-2">
      <Input
        value={model.id}
        aria-label="Model ID"
        placeholder="Model ID"
        spellCheck={false}
        onChange={(event) => onChange({ ...model, id: event.target.value })}
      />
      <Input
        value={model.name}
        aria-label="Display name"
        placeholder="Display name"
        onChange={(event) => onChange({ ...model, name: event.target.value })}
      />
      <Input
        type="number"
        min={0}
        value={model.contextWindow ?? ""}
        aria-label="Context size in tokens"
        placeholder="Context"
        onChange={(event) =>
          onChange({
            ...model,
            contextWindow: Number(event.target.value) || null,
          })
        }
      />
      <Button
        variant={model.efforts.length ? "secondary" : "outline"}
        size="sm"
        aria-pressed={model.efforts.length > 0}
        title="The model supports effort levels"
        onClick={() =>
          onChange({ ...model, efforts: model.efforts.length ? [] : EFFORTS })
        }
      >
        Effort
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${model.name || "model"}`}
        onClick={onRemove}
      >
        <Trash2Icon />
      </Button>
    </div>
  )
}
