/**
 * Shows what the agent did between two pieces of text: thoughts, edited files, commands
 * and other tools. Every row can be expanded for details.
 */

import { memo } from "react"
import {
  type LucideIcon,
  BrainIcon,
  ChevronRightIcon,
  CodeIcon,
  FilePenIcon,
  GlobeIcon,
  SearchIcon,
  SquareTerminalIcon,
  WrenchIcon,
} from "lucide-react"

import { DiffStat, DiffView } from "@/components/chat/diff-view"
import { iconForFile, LanguageIcon } from "@/components/chat/language-icon"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import { openInEditor } from "@/lib/editor"
import { relativePath, splitPath } from "@/lib/format"
import { useApp } from "@/lib/store"
import type { Block } from "@/lib/transcript"
import type { FileChange, Tool, ToolKind } from "@/lib/types"

const TOOLS: Record<
  ToolKind,
  { icon: LucideIcon; running: string; done: string; failed: string }
> = {
  edit: {
    icon: FilePenIcon,
    running: "Editing",
    done: "Edited",
    failed: "Could not edit",
  },
  command: {
    icon: SquareTerminalIcon,
    running: "Running",
    done: "Ran",
    failed: "Failed to run",
  },
  read: {
    icon: CodeIcon,
    running: "Reading",
    done: "Read",
    failed: "Could not read",
  },
  search: {
    icon: SearchIcon,
    running: "Searching for",
    done: "Searched for",
    failed: "Could not search for",
  },
  web: {
    icon: GlobeIcon,
    running: "Opening",
    done: "Opened",
    failed: "Could not open",
  },
  other: {
    icon: WrenchIcon,
    running: "Using",
    done: "Used",
    failed: "Could not use",
  },
}

type ActivityPart = Extract<Block, { type: "activity" }>["parts"][number]

type Row =
  | { type: "files"; id: string; files: FileChange[] }
  | { type: "part"; id: string; part: ActivityPart }

function groupFiles(parts: ActivityPart[]): Row[] {
  const rows: Row[] = []
  for (const part of parts) {
    const files = part.type === "tool" ? part.tool.files : []
    const last = rows.at(-1)
    if (files.length === 0) rows.push({ type: "part", id: part.id, part })
    else if (last?.type === "files") last.files.push(...files)
    else rows.push({ type: "files", id: part.id, files: [...files] })
  }
  return rows
}

export const Activity = memo(function Activity({
  parts,
  cwd,
  active,
}: {
  parts: ActivityPart[]
  cwd: string
  active: boolean
}) {
  const showThoughts = useApp((state) => state.settings.showThoughts)
  const visible = showThoughts
    ? parts
    : parts.filter((part) => part.type !== "thinking")
  if (visible.length === 0) return null
  return (
    <Trace>
      {groupFiles(visible).map((row) =>
        row.type === "files" ? (
          <div
            key={row.id}
            data-surface="card"
            className="flex flex-col overflow-hidden py-1"
          >
            {row.files.map((file, index) => (
              <FileRow key={index} file={file} cwd={cwd} />
            ))}
          </div>
        ) : row.part.type === "thinking" ? (
          <Thought
            key={row.id}
            text={row.part.text}
            active={active && row.part === parts.at(-1)}
          />
        ) : (
          <ToolRow key={row.id} tool={row.part.tool} cwd={cwd} />
        )
      )}
    </Trace>
  )
})

function Thought({ text, active }: { text: string; active: boolean }) {
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine status={active ? "running" : undefined}>
          <TraceIcon>
            <BrainIcon />
          </TraceIcon>
          <TraceTitle>{active ? "Thinking" : "Thought it through"}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <p className="text-sm whitespace-pre-wrap">{text}</p>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}

export function FileRow({ file, cwd }: { file: FileChange; cwd: string }) {
  const [folder, name] = splitPath(relativePath(file.path, cwd))
  return (
    <Collapsible className="group/row relative">
      <Button
        variant="secondary"
        size="icon-xs"
        aria-label={`Open ${name} in the editor`}
        title="Open in the editor"
        className="absolute top-1 right-9.5 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
        onClick={() => openInEditor(file.path)}
      >
        <CodeIcon />
      </Button>
      <CollapsibleTrigger className="group/file flex w-full min-w-0 items-center gap-2 px-3.5 py-1.5 text-left text-sm outline-none hover:bg-muted/50 focus-visible:bg-muted">
        <LanguageIcon icon={iconForFile(name)} />
        <span className="flex min-w-0" title={file.path}>
          <span className="truncate text-muted-foreground">{folder}</span>
          <span className="shrink-0">{name}</span>
        </span>
        <DiffStat added={file.added} removed={file.removed} />
        <ChevronRightIcon className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-aria-expanded/file:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <DiffView file={file} />
      </CollapsibleContent>
    </Collapsible>
  )
}

function ToolRow({ tool, cwd }: { tool: Tool; cwd: string }) {
  const labels = TOOLS[tool.kind]
  const title =
    tool.kind === "read" || tool.kind === "edit"
      ? relativePath(tool.title, cwd)
      : tool.title
  const line = (
    <TraceLine
      status={
        tool.status === "running"
          ? "running"
          : tool.status === "failed"
            ? "error"
            : undefined
      }
    >
      <TraceIcon>
        <labels.icon />
      </TraceIcon>
      <TraceTitle className="shrink-0">{labels[tool.status]}</TraceTitle>
      <TraceDescription className="min-w-0 shrink truncate font-mono text-xs">
        {title}
      </TraceDescription>
    </TraceLine>
  )
  if (!tool.output) return <div>{line}</div>
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <pre className="max-h-64 overflow-auto font-mono text-xs leading-5 whitespace-pre-wrap">
          {tool.output}
        </pre>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  )
}
