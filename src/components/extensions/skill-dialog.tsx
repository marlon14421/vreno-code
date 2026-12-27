/**
 * Adds skills from GitHub or a folder, or creates a new one. Added skills belong to this
 * app and work with every provider.
 */

import { useState } from "react"
import { FolderOpenIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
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
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { backend } from "@/lib/api"
import { useApp } from "@/lib/store"
import type { FoundSkill } from "@/lib/types"

export function SkillDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const close = () => onOpenChange(false)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add skills</DialogTitle>
          <DialogDescription>
            Added skills work with every provider. They can contain programs, so
            only add skills you trust.
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="import" className="min-h-0 flex-1 gap-4">
          <TabsList>
            <TabsTrigger value="import">GitHub or folder</TabsTrigger>
            <TabsTrigger value="create">Write your own</TabsTrigger>
          </TabsList>
          <TabsContent value="import" className="flex min-h-0 flex-col gap-4">
            <ImportSkills onDone={close} />
          </TabsContent>
          <TabsContent value="create" className="flex min-h-0 flex-col gap-4">
            <CreateSkill onDone={close} />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

function useWork() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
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
  return { busy, error, run }
}

function ImportSkills({ onDone }: { onDone: () => void }) {
  const refresh = useApp((state) => state.refreshExtensions)
  const [source, setSource] = useState("")
  const [found, setFound] = useState<FoundSkill[] | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const { busy, error, run } = useWork()

  const search = (from: string) =>
    run(async () => {
      setFound(null)
      const skills = await backend.findSkills(from)
      setFound(skills)
      setPicked(skills.length === 1 ? [skills[0].folder] : [])
    })

  const add = () =>
    run(async () => {
      await backend.addSkills(picked)
      await refresh()
      toast.add({
        type: "success",
        title: `${picked.length} ${picked.length === 1 ? "skill" : "skills"} added`,
      })
      onDone()
    })

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy && source.trim()) void search(source)
      }}
    >
      <Field>
        <FieldLabel htmlFor="skill-source">Source</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="skill-source"
            autoFocus
            value={source}
            spellCheck={false}
            placeholder="owner/repository or a GitHub address"
            onChange={(event) => setSource(event.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Choose a folder"
            disabled={busy}
            onClick={async () => {
              const folder = await backend.pickFolder()
              if (!folder) return
              setSource(folder)
              void search(folder)
            }}
          >
            <FolderOpenIcon />
          </Button>
          <Button
            type="submit"
            variant="outline"
            disabled={busy || !source.trim()}
          >
            {busy && <Spinner data-icon="inline-start" />}
            Find
          </Button>
        </div>
      </Field>
      {found && (
        <div className="flex min-h-0 flex-col gap-1">
          {found.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="self-end"
              onClick={() =>
                setPicked(
                  picked.length === found.length
                    ? []
                    : found.map(({ folder }) => folder)
                )
              }
            >
              {picked.length === found.length ? "Select none" : "Select all"}
            </Button>
          )}
          <div className="flex max-h-72 flex-col gap-3 overflow-x-hidden overflow-y-auto rounded-lg border p-3">
            {found.map(({ name, description, folder }) => (
              <Field key={folder} orientation="horizontal">
                <Checkbox
                  id={folder}
                  checked={picked.includes(folder)}
                  onCheckedChange={(on) =>
                    setPicked(
                      on
                        ? [...picked, folder]
                        : picked.filter((entry) => entry !== folder)
                    )
                  }
                />
                <FieldContent>
                  <FieldLabel htmlFor={folder}>{name}</FieldLabel>
                  <FieldDescription className="line-clamp-2">
                    {description}
                  </FieldDescription>
                </FieldContent>
              </Field>
            ))}
          </div>
        </div>
      )}
      {error && <FieldError className="wrap-anywhere">{error}</FieldError>}
      <DialogFooter>
        <Button
          type="button"
          disabled={busy || picked.length === 0}
          onClick={() => void add()}
        >
          {picked.length > 1 ? `Add ${picked.length} skills` : "Add skill"}
        </Button>
      </DialogFooter>
    </form>
  )
}

function CreateSkill({ onDone }: { onDone: () => void }) {
  const refresh = useApp((state) => state.refreshExtensions)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [instructions, setInstructions] = useState("")
  const { busy, error, run } = useWork()
  const canSave = name.trim() && description.trim() && instructions.trim()

  const save = () =>
    run(async () => {
      await backend.createSkill(name.trim(), description, instructions)
      await refresh()
      toast.add({ type: "success", title: `${name.trim()} was added` })
      onDone()
    })

  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault()
        if (canSave && !busy) void save()
      }}
    >
      <FieldGroup className="gap-4">
        <Field>
          <FieldLabel htmlFor="skill-name">Name</FieldLabel>
          <Input
            id="skill-name"
            value={name}
            placeholder="release-notes"
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="skill-description">
            When should an agent use it?
          </FieldLabel>
          <Input
            id="skill-description"
            value={description}
            placeholder="Use when writing release notes"
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="skill-instructions">Instructions</FieldLabel>
          <Textarea
            id="skill-instructions"
            value={instructions}
            className="h-40 resize-none"
            onChange={(event) => setInstructions(event.target.value)}
          />
        </Field>
      </FieldGroup>
      {error && <FieldError className="wrap-anywhere">{error}</FieldError>}
      <DialogFooter>
        <Button type="submit" disabled={busy || !canSave}>
          {busy && <Spinner data-icon="inline-start" />}
          Create skill
        </Button>
      </DialogFooter>
    </form>
  )
}
