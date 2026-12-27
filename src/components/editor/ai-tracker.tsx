/**
 * The AI tracker follows the agents while they write files of the open project. The editor
 * switches to the written file, marks the new lines and keeps only this file open.
 */

import { useEffect, useLayoutEffect } from "react"
import { RadarIcon } from "lucide-react"

import {
  closeModel,
  hurryWriting,
  isOpen,
  monaco,
  openAsBefore,
  openModel,
  reload,
} from "@/components/editor/monaco"
import { Switch } from "@/components/ui/switch"
import { backend } from "@/lib/api"
import { fullPath, isShown, layoutOf, setLayout, useEditor } from "@/lib/editor"
import { isRemote, samePath } from "@/lib/format"
import { allPaths, changePanes, NO_LAYOUT, openTab, panesOf } from "@/lib/split"
import { isRunning, onTool, useApp } from "@/lib/store"
import {
  addedLines,
  type AddedLine,
  onlyActive,
  projectPath,
  writtenSince,
} from "@/lib/tracker"
import { cn } from "@/lib/utils"

const LOOK_INTERVAL = 1500
const SHOW_TIME = 700
const SWITCH_TIME = 250
const MAX_WAITING = 4
const MAX_FILES = 500

interface Step {
  path: string
  isWritten: boolean
  diff: string
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function workingIn(root: string) {
  const state = useApp.getState()
  return state.chats.find(
    ({ id, cwd }) => isRunning(state, id) && samePath(cwd, root)
  )?.id
}

function isWorkingIn(root: string) {
  return workingIn(root) !== undefined
}

function showAuthor(chatId: string | undefined) {
  const last = useApp.getState().messages[chatId ?? ""]?.at(-1)
  if (last?.role !== "assistant") return
  const { modelName, providerId } = last
  useEditor.setState({ author: { modelName, providerId } })
}

function matching(model: monaco.editor.ITextModel, lines: AddedLine[]) {
  return lines
    .filter(
      ({ line, text }) =>
        line <= model.getLineCount() && model.getLineContent(line) === text
    )
    .map(({ line }) => line)
}

function startShowing(root: string) {
  let waiting: Step[] = []
  let isBusy = false
  let isStopped = false
  let last = { path: "", time: 0 }

  const show = async ({ path, isWritten, diff }: Step) => {
    if (!isWritten) {
      const [time] = await backend.fileTimes(root, [path])
      if (!time) return
    }
    const isNew = isWritten && !isOpen(path)
    const play = isNew ? await openAsBefore(root, path, diff) : null
    const model = await openModel(root, path)
    if (isStopped || model.isDisposed()) return void play?.()
    const wasShown = isShown(root, path)
    if (!wasShown) {
      if (document.activeElement?.closest("[data-slot=code-editor]")) {
        ;(document.activeElement as HTMLElement).blur()
      }
      useEditor.setState({ quietPath: path })
      setLayout(root, openTab(layoutOf(root), path))
    }
    useEditor.setState({ diff: null })
    if (!isWritten) return
    if (!wasShown) await wait(SWITCH_TIME)
    if (play) return play()
    await reload(path, false, true)
    if (!isNew || model.isDisposed()) return
    const found = matching(model, addedLines(diff))
    if (found.length) useEditor.setState({ written: { path, lines: found } })
  }

  const work = async () => {
    if (isBusy) return
    isBusy = true
    while (waiting.length && !isStopped) {
      const rest = last.time + SHOW_TIME - Date.now()
      if (waiting[0].path !== last.path && rest > 0) {
        await wait(rest)
        continue
      }
      const step = waiting.shift()
      if (!step) break
      await show(step).catch(() => undefined)
      last = { path: step.path, time: Date.now() }
    }
    isBusy = false
  }

  return {
    add(step: Step) {
      waiting = [
        ...waiting.filter(({ path }) => path !== step.path),
        step,
      ].slice(-MAX_WAITING)
      if (isBusy && step.isWritten) hurryWriting()
      void work()
    },
    stop() {
      isStopped = true
    },
  }
}

export function useAiTracker(root: string) {
  const isOn = useApp((state) => state.editorLayout.followAi)
  const isWorking = useApp(
    (state) => state.editorLayout.followAi && isWorkingIn(root)
  )
  const open = useApp((state) => state.openFiles[root] ?? NO_LAYOUT)
  const files = useEditor((state) => state.files)

  useLayoutEffect(() => {
    if (!isOn) return
    const isUnsaved = (path: string) => files[path]?.isDirty ?? false
    const hasMore = panesOf(open.root).some(
      (pane) => onlyActive(pane, isUnsaved).paths.length < pane.paths.length
    )
    if (!hasMore) return
    const next = changePanes(open, (pane) => onlyActive(pane, isUnsaved))
    setLayout(root, next)
    const kept = allPaths(next)
    for (const path of allPaths(open)) {
      if (!kept.includes(path)) closeModel(path)
    }
  }, [isOn, root, open, files])

  useEffect(() => {
    if (!isOn) return
    const steps = startShowing(root)
    const reported = new Set<string>()
    let known: Map<string, string> | null = null
    let isLooking = false

    const stopListening = onTool((chatId, tool) => {
      const chat = useApp.getState().chats.find(({ id }) => id === chatId)
      if (tool.kind !== "edit" || tool.status === "failed") return
      if (!chat || !samePath(chat.cwd, root)) return
      showAuthor(chatId)
      const isWritten = tool.status === "done"
      if (!isWritten && isRemote(root)) return
      const changes = tool.files.length
        ? tool.files
        : [{ path: tool.title, diff: "" }]
      for (const { path: name, diff } of changes) {
        const path = projectPath(name, root)
        if (!path) continue
        reported.add(path)
        steps.add({ path, isWritten, diff })
      }
    })

    const look = async () => {
      if (isLooking) return
      isLooking = true
      const status = await backend.gitStatus(root).catch(() => null)
      const paths = (status?.files ?? [])
        .filter(({ kind }) => kind !== "deleted")
        .slice(0, MAX_FILES)
        .map(({ path }) => fullPath(root, path))
      const times = await backend.fileTimes(root, paths).catch(() => null)
      isLooking = false
      if (!times) return
      const found = new Map(paths.map((path, index) => [path, times[index]]))
      const written = known ? writtenSince(known, found) : []
      known = found
      for (const path of written) {
        if (!reported.has(path)) steps.add({ path, isWritten: true, diff: "" })
      }
      reported.clear()
    }

    let wasWorking = false
    const tick = () => {
      const isNow = isWorkingIn(root)
      if (isNow && !wasWorking) known = null
      if (isNow || wasWorking) void look()
      wasWorking = isNow
    }
    const timer = isRemote(root) ? undefined : setInterval(tick, LOOK_INTERVAL)
    const stopWatching = useApp.subscribe(() => {
      if (!isRemote(root) && !wasWorking && isWorkingIn(root)) tick()
    })
    return () => {
      steps.stop()
      stopListening()
      stopWatching()
      clearInterval(timer)
    }
  }, [isOn, root])

  useEffect(() => {
    if (isWorking) showAuthor(workingIn(root))
    useEditor.setState({ isTracking: isWorking })
    return () => useEditor.setState({ isTracking: false })
  }, [isWorking, root])
}

export function AiTracker() {
  const isOn = useApp((state) => state.editorLayout.followAi)
  const update = useApp((state) => state.updateLayout)
  const isTracking = useEditor((state) => state.isTracking)
  return (
    <label
      data-surface="card"
      title={
        "AI Tracker\nFollows the AI while it writes files in this project and keeps only that file open."
      }
      className="flex h-9 shrink-0 cursor-pointer items-center gap-2 px-3 text-xs hover:bg-(--fill-hover)"
    >
      <RadarIcon
        className={cn(
          "size-4 shrink-0",
          isOn ? "text-primary" : "text-muted-foreground",
          isTracking && "animate-pulse"
        )}
      />
      <span className="flex-1 truncate font-medium">AI Tracker</span>
      <Switch
        size="sm"
        aria-label="AI Tracker"
        checked={isOn}
        onCheckedChange={(followAi) => update({ followAi })}
      />
    </label>
  )
}
