/**
 * Adds or edits an MCP server: a program on this computer, a web address or a pasted
 * configuration. After saving, the server is started once to check that it works.
 */

import { useState } from "react"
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
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { backend } from "@/lib/api"
import {
  EMPTY_SERVER,
  joinCommand,
  parseServers,
  safeName,
  splitCommand,
} from "@/lib/servers"
import { useApp } from "@/lib/store"
import type { ServerDefinition } from "@/lib/types"

export async function checkServer(name: string) {
  try {
    const count = await backend.checkServer(name)
    toast.add({
      type: "success",
      title: `${name} works`,
      description: `It offers ${count} ${count === 1 ? "tool" : "tools"}.`,
    })
  } catch (error) {
    toast.add({
      type: "error",
      title: `${name} did not answer`,
      description: String(error),
    })
  }
}

export function ServerDialog({
  server,
  onClose,
}: {
  server: ServerDefinition | "new" | null
  onClose: () => void
}) {
  return (
    <Dialog open={server !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
        {server && (
          <ServerForm
            server={server === "new" ? null : server}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

type Kind = "command" | "web" | "paste"
type Pair = { name: string; value: string }

function ServerForm({
  server,
  onClose,
}: {
  server: ServerDefinition | null
  onClose: () => void
}) {
  const refresh = useApp((state) => state.refreshExtensions)
  const [kind, setKind] = useState<Kind>(server?.url ? "web" : "command")
  const [name, setName] = useState(server?.name ?? "")
  const [command, setCommand] = useState(
    server ? joinCommand([server.command, ...server.args]) : ""
  )
  const [url, setUrl] = useState(server?.url ?? "")
  const [pasted, setPasted] = useState("")
  const [pairs, setPairs] = useState<Pair[]>(
    Object.keys(server?.values ?? {}).map((name) => ({ name, value: "" }))
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isComplete =
    kind === "paste"
      ? pasted.trim()
      : name.trim() && (kind === "web" ? url.trim() : command.trim())

  const read = (): ServerDefinition[] => {
    if (kind === "paste") return parseServers(pasted)
    const [program, ...args] = splitCommand(command)
    return [
      {
        ...EMPTY_SERVER,
        name: server?.name ?? safeName(name),
        ...(kind === "web"
          ? { url: url.trim(), sse: server?.sse ?? false }
          : { command: program, args }),
        values: Object.fromEntries(
          pairs
            .filter((pair) => pair.name.trim())
            .map((pair) => [pair.name.trim(), pair.value])
        ),
      },
    ]
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const servers = read()
      if (!server) {
        const known = (await backend.listServers()).map(({ name }) => name)
        const taken = servers.find(({ name }) => known.includes(name))
        if (taken) throw new Error(`You already added ${taken.name}`)
      }
      for (const entry of servers) await backend.saveServer(entry)
      await refresh()
      onClose()
      for (const { name } of servers) void checkServer(name)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusy(false)
    }
  }

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault()
        if (isComplete && !busy) void save()
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {server ? `Edit ${server.name}` : "Add MCP server"}
        </DialogTitle>
        <DialogDescription>
          Works with every provider. A command runs on this computer, so only
          add servers you trust.
        </DialogDescription>
      </DialogHeader>
      <div className="-mx-4 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-1">
        <Tabs value={kind} onValueChange={(next: Kind) => setKind(next)}>
          <TabsList>
            <TabsTrigger value="command">Command</TabsTrigger>
            <TabsTrigger value="web">Web address</TabsTrigger>
            {!server && <TabsTrigger value="paste">Paste JSON</TabsTrigger>}
          </TabsList>
        </Tabs>
        {kind === "paste" ? (
          <Field>
            <FieldLabel htmlFor="server-json">Configuration</FieldLabel>
            <Textarea
              id="server-json"
              value={pasted}
              spellCheck={false}
              className="h-52 resize-none font-mono text-xs"
              placeholder={`{\n  "mcpServers": {\n    "name": { "command": "npx", "args": ["-y", "package"] }\n  }\n}`}
              onChange={(event) => setPasted(event.target.value)}
            />
            <FieldDescription>
              Copy it from the instructions of the server.
            </FieldDescription>
          </Field>
        ) : (
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="server-name">Name</FieldLabel>
              <Input
                id="server-name"
                value={name}
                disabled={server !== null}
                spellCheck={false}
                placeholder="my-server"
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            {kind === "command" ? (
              <Field>
                <FieldLabel htmlFor="server-command">Command</FieldLabel>
                <Input
                  id="server-command"
                  value={command}
                  spellCheck={false}
                  placeholder="npx -y some-mcp-server"
                  onChange={(event) => setCommand(event.target.value)}
                />
              </Field>
            ) : (
              <Field>
                <FieldLabel htmlFor="server-url">Address</FieldLabel>
                <Input
                  id="server-url"
                  value={url}
                  spellCheck={false}
                  placeholder="https://example.com/mcp"
                  onChange={(event) => setUrl(event.target.value)}
                />
              </Field>
            )}
            <PairList
              label={kind === "web" ? "Headers" : "Variables"}
              pairs={pairs}
              saved={Object.keys(server?.values ?? {})}
              onChange={setPairs}
            />
          </FieldGroup>
        )}
      </div>
      {error && <FieldError className="wrap-anywhere">{error}</FieldError>}
      <DialogFooter>
        <Button type="submit" disabled={busy || !isComplete}>
          {busy && <Spinner data-icon="inline-start" />}
          Save and check
        </Button>
      </DialogFooter>
    </form>
  )
}

function PairList({
  label,
  pairs,
  saved,
  onChange,
}: {
  label: string
  pairs: Pair[]
  saved: string[]
  onChange: (pairs: Pair[]) => void
}) {
  const change = (index: number, changes: Partial<Pair>) =>
    onChange(
      pairs.map((pair, position) =>
        position === index ? { ...pair, ...changes } : pair
      )
    )
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{label}</h3>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...pairs, { name: "", value: "" }])}
        >
          <PlusIcon data-icon="inline-start" />
          Add
        </Button>
      </div>
      {pairs.map((pair, index) => (
        <div key={index} className="flex gap-2">
          <Input
            value={pair.name}
            aria-label="Name"
            spellCheck={false}
            placeholder={label === "Headers" ? "Authorization" : "API_KEY"}
            onChange={(event) => change(index, { name: event.target.value })}
          />
          <Input
            type="password"
            autoComplete="off"
            value={pair.value}
            aria-label={`Value of ${pair.name || "the new entry"}`}
            placeholder={saved.includes(pair.name) ? "Saved" : "Value"}
            onChange={(event) => change(index, { value: event.target.value })}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Remove ${pair.name || "entry"}`}
            onClick={() =>
              onChange(pairs.filter((_, position) => position !== index))
            }
          >
            <Trash2Icon />
          </Button>
        </div>
      ))}
      <p className="text-sm text-muted-foreground">
        Values stay in the credential store of this computer.
      </p>
    </section>
  )
}
