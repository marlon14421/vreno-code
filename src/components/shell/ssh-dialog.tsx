/**
 * Adds, edits and opens a saved SSH connection: computer, password and project folder.
 */

import { useEffect, useId, useState } from "react"
import { ChevronUpIcon, FolderIcon, FolderOpenIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { backend } from "@/lib/api"
import { addressOf } from "@/lib/format"
import { useApp } from "@/lib/store"
import type { FolderEntry, RemoteInfo, SshConnection } from "@/lib/types"

export function SshDialog() {
  const edited = useApp((state) => state.editedConnection)
  const close = () => useApp.setState({ editedConnection: null })
  return (
    <Dialog open={edited !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-lg">
        {edited && (
          <ConnectionForm
            key={edited === "new" ? "new" : edited.id}
            connection={edited === "new" ? null : edited}
            onClose={close}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

type Problem =
  | { kind: "password" }
  | { kind: "unknown"; fingerprint: string }
  | { kind: "error"; text: string }

function ConnectionForm({
  connection,
  onClose,
}: {
  connection: SshConnection | null
  onClose: () => void
}) {
  const saveConnection = useApp((state) => state.saveConnection)
  const openConnection = useApp((state) => state.openConnection)
  const hostList = useId()
  const [id] = useState(() => connection?.id ?? crypto.randomUUID())
  const [known, setKnown] = useState<string[]>([])
  const [name, setName] = useState(connection?.name ?? "")
  const [host, setHost] = useState(connection?.host ?? "")
  const [key, setKey] = useState(connection?.key ?? "")
  const [password, setPassword] = useState("")
  const [hasPassword, setHasPassword] = useState(false)
  const [path, setPath] = useState(connection?.path ?? "")
  const [info, setInfo] = useState<RemoteInfo | null>(null)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void backend.sshHosts().then(setKnown)
    if (!connection) return
    void backend
      .hasSshPassword(addressOf(connection.host, "/"))
      .then(setHasPassword)
  }, [connection])

  const target = host.trim().replace(/^ssh:\/\//, "")
  const result: SshConnection = {
    id,
    name: name.trim() || target,
    host: target,
    path: path.trim().startsWith("/") ? path.trim() : `/${path.trim()}`,
    key: key.trim() || undefined,
  }
  const canSave =
    info ||
    (connection?.host === target &&
      !password &&
      (connection.key ?? "") === key.trim())

  const connect = async (trust?: string) => {
    setBusy(true)
    setProblem(null)
    setInfo(null)
    try {
      const address = addressOf(target, "/")
      const found = await backend.sshConnect(
        address,
        password,
        trust,
        key.trim()
      )
      if (found.status === "connected") {
        setInfo(found)
        setPath((current) => current || found.home)
        if (password) setHasPassword(true)
      } else if (found.status === "unknownHost") {
        setProblem({ kind: "unknown", fingerprint: found.fingerprint })
      } else {
        setProblem({ kind: "password" })
      }
    } catch (reason) {
      setProblem({ kind: "error", text: String(reason) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy || !target) return
        if (info) {
          openConnection(result)
          onClose()
        } else if (problem?.kind !== "unknown") void connect()
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {connection ? `Edit ${connection.name}` : "Add SSH connection"}
        </DialogTitle>
        <DialogDescription>
          Agents, commands and files run on the other computer.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="ssh-host">Computer</FieldLabel>
          <Input
            id="ssh-host"
            autoFocus
            list={hostList}
            value={host}
            spellCheck={false}
            placeholder="user@host or user@host:2222"
            onChange={(event) => {
              setHost(event.target.value)
              setInfo(null)
              setProblem(null)
              setHasPassword(false)
            }}
          />
          <datalist id={hostList}>
            {known.map((entry) => (
              <option key={entry} value={entry} />
            ))}
          </datalist>
        </Field>
        <Field>
          <FieldLabel htmlFor="ssh-name">Name</FieldLabel>
          <Input
            id="ssh-name"
            value={name}
            placeholder={target || "My server"}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="ssh-key">SSH key</FieldLabel>
          <div className="flex gap-2">
            <Input
              id="ssh-key"
              value={key}
              spellCheck={false}
              placeholder="Optional, for example ~/.ssh/id_ed25519"
              onChange={(event) => {
                setKey(event.target.value)
                setInfo(null)
              }}
            />
            <Button
              variant="outline"
              size="icon"
              aria-label="Choose a key file"
              onClick={async () => {
                const [file] = await backend.pickFiles()
                if (!file) return
                setKey(file)
                setInfo(null)
              }}
            >
              <FolderOpenIcon />
            </Button>
          </div>
        </Field>
        <Field>
          <FieldLabel htmlFor="ssh-password">
            Password or key passphrase
          </FieldLabel>
          <Input
            id="ssh-password"
            type="password"
            autoComplete="off"
            value={password}
            placeholder={
              hasPassword ? "Saved. Enter a new one to replace it" : "Optional"
            }
            onChange={(event) => {
              setPassword(event.target.value)
              setInfo(null)
            }}
          />
          <FieldDescription>
            Without a key and password, your usual SSH keys are used. A password
            stays in the credential store of this computer.
          </FieldDescription>
        </Field>
        {info && (
          <>
            <Alert>
              <AlertTitle>Connected to {info.system}</AlertTitle>
              <AlertDescription>
                {info.agents.length
                  ? `Agents found there: ${info.agents.join(", ")}`
                  : "No agents are installed there. Your custom providers still work."}
              </AlertDescription>
            </Alert>
            <Field>
              <FieldLabel htmlFor="ssh-path">Folder</FieldLabel>
              <Input
                id="ssh-path"
                value={path}
                spellCheck={false}
                onChange={(event) => setPath(event.target.value)}
              />
              <FolderList host={target} path={result.path} onPick={setPath} />
            </Field>
          </>
        )}
        {problem?.kind === "unknown" && (
          <Alert>
            <AlertTitle>Is this your computer?</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-2 wrap-anywhere">
              <span>
                You connect to it for the first time. Compare its fingerprint if
                you can: {problem.fingerprint}
              </span>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void connect(problem.fingerprint)}
              >
                Trust and connect
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {problem?.kind === "password" && (
          <Alert variant="destructive">
            <AlertTitle>Access was denied</AlertTitle>
            <AlertDescription>
              {password || hasPassword
                ? "The user name, the password or the key is wrong."
                : "The SSH key was not accepted. Enter a password or choose another key."}
            </AlertDescription>
          </Alert>
        )}
        {problem?.kind === "error" && (
          <Alert variant="destructive">
            <AlertTitle>No connection</AlertTitle>
            <AlertDescription className="wrap-anywhere whitespace-pre-wrap">
              {problem.text}
            </AlertDescription>
          </Alert>
        )}
      </FieldGroup>
      <DialogFooter>
        {canSave && (
          <Button
            variant="outline"
            onClick={() => {
              saveConnection(result)
              onClose()
            }}
          >
            Save
          </Button>
        )}
        <Button
          type="submit"
          disabled={!target || busy || problem?.kind === "unknown"}
        >
          {busy && <Spinner data-icon="inline-start" />}
          {info ? "Open folder" : "Connect"}
        </Button>
      </DialogFooter>
    </form>
  )
}

function FolderList({
  host,
  path,
  onPick,
}: {
  host: string
  path: string
  onPick: (path: string) => void
}) {
  const [folders, setFolders] = useState<FolderEntry[] | null>(null)
  const parent = path.replace(/\/[^/]*\/?$/, "") || "/"

  useEffect(() => {
    let isCurrent = true
    const timer = setTimeout(() => {
      backend
        .listFolder(addressOf(host, "/"), addressOf(host, path))
        .then((entries) => entries.filter(({ isFolder }) => isFolder))
        .catch(() => [])
        .then((found) => isCurrent && setFolders(found))
    }, 300)
    return () => {
      isCurrent = false
      clearTimeout(timer)
    }
  }, [host, path])

  const visible = folders?.filter(({ name }) => !name.startsWith(".")) ?? []
  return (
    <div
      aria-label="Folders on the other computer"
      className="h-36 overflow-y-auto rounded-lg border p-1"
    >
      {path !== "/" && (
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start font-normal"
          onClick={() => onPick(parent)}
        >
          <ChevronUpIcon data-icon="inline-start" />
          Parent folder
        </Button>
      )}
      {visible.map(({ name }) => (
        <Button
          key={name}
          variant="ghost"
          size="sm"
          className="w-full justify-start font-normal"
          onClick={() => onPick(`${path.replace(/\/$/, "")}/${name}`)}
        >
          <FolderIcon data-icon="inline-start" />
          <span className="truncate">{name}</span>
        </Button>
      ))}
      {folders === null && <Spinner className="m-2" />}
      {folders && visible.length === 0 && (
        <p className="p-2 text-sm text-muted-foreground">No folders inside</p>
      )}
    </div>
  )
}
