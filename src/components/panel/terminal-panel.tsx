/**
 * Interactive terminal in the project folder. Terminals keep running in the background
 * when the user switches tabs or chats and are shared by all chats of a folder.
 */

import { useEffect, useRef, useState } from "react"
import { PlusIcon } from "lucide-react"
import { FitAddon } from "@xterm/addon-fit"
import { type ITheme, Terminal } from "@xterm/xterm"

import "@xterm/xterm/css/xterm.css"

import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { backend } from "@/lib/api"
import { useApp } from "@/lib/store"

interface Session {
  id: string
  terminal: Terminal
  fit: FitAddon
  element: HTMLDivElement
}

const sessions = new Map<string, Session>()

const DARK: ITheme = {
  background: "#171717",
  foreground: "#fafafa",
}

const LIGHT: ITheme = {
  background: "#fafafa",
  foreground: "#171717",
  black: "#171717",
  red: "#b91c1c",
  green: "#15803d",
  yellow: "#a16207",
  blue: "#1d4ed8",
  magenta: "#a21caf",
  cyan: "#0e7490",
  white: "#737373",
  brightBlack: "#737373",
  brightRed: "#dc2626",
  brightGreen: "#16a34a",
  brightYellow: "#a16207",
  brightBlue: "#2563eb",
  brightMagenta: "#c026d3",
  brightCyan: "#0891b2",
  brightWhite: "#404040",
}

function themeNow(): ITheme {
  const root = document.documentElement
  const styles = getComputedStyle(root)
  const context = document.createElement("canvas").getContext("2d", {
    willReadFrequently: true,
  })
  const read = (name: string, fallback?: string) => {
    if (!context) return fallback
    context.fillStyle = styles.getPropertyValue(name).trim()
    context.fillRect(0, 0, 1, 1)
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
    return `rgb(${red}, ${green}, ${blue})`
  }
  const base = root.classList.contains("dark") ? DARK : LIGHT
  const foreground = read("--sidebar-foreground", base.foreground)
  return {
    ...base,
    background: read("--sidebar", base.background),
    foreground,
    cursor: foreground,
    selectionBackground: read("--terminal-selection"),
  }
}

function createSession(folder: string, onEnd: () => void): Session {
  const terminal = new Terminal({
    cursorBlink: true,
    fontFamily: "Cascadia Mono, Consolas, SF Mono, Menlo, monospace",
    scrollback: 5000,
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  const session: Session = {
    id: crypto.randomUUID(),
    terminal,
    fit,
    element: document.createElement("div"),
  }
  session.element.className = "size-full"
  const end = (message: string) => {
    if (sessions.get(folder) !== session) return
    terminal.write(`\r\n\x1b[2m${message}\x1b[0m\r\n`)
    onEnd()
  }
  terminal.onData((data) => void backend.terminal.write(session.id, data))
  terminal.onResize(
    ({ cols, rows }) => void backend.terminal.resize(session.id, cols, rows)
  )
  requestAnimationFrame(() => {
    backend.terminal
      .open(
        session.id,
        folder,
        { cols: terminal.cols, rows: terminal.rows },
        (bytes) =>
          bytes.length ? terminal.write(bytes) : end("The shell has ended.")
      )
      .catch((error) => end(String(error)))
  })
  sessions.set(folder, session)
  return session
}

function closeSession(folder: string) {
  const session = sessions.get(folder)
  if (!session) return
  sessions.delete(folder)
  void backend.terminal.close(session.id)
  session.terminal.dispose()
}

export function TerminalPanel({ folder }: { folder: string | null }) {
  const host = useRef<HTMLDivElement>(null)
  const [run, setRun] = useState(0)
  const [ended, setEnded] = useState(false)
  const { theme, design } = useTheme()
  const fontSize = useApp((state) => state.settings.terminalFontSize)

  useEffect(() => {
    const parent = host.current
    if (!parent || !folder) return
    const known = sessions.get(folder)
    const session = known ?? createSession(folder, () => setEnded(true))
    parent.append(session.element)
    if (!known) session.terminal.open(session.element)
    const observer = new ResizeObserver(() => session.fit.fit())
    observer.observe(parent)
    session.fit.fit()
    session.terminal.focus()
    return () => {
      observer.disconnect()
      session.element.remove()
    }
  }, [folder, run])

  useEffect(() => {
    const session = folder ? sessions.get(folder) : undefined
    if (!session) return
    session.terminal.options.theme = themeNow()
    session.terminal.options.fontSize = fontSize
    session.fit.fit()
  }, [folder, run, theme, design, fontSize])

  if (!folder) {
    return (
      <p className="p-4 text-xs text-muted-foreground">
        Open a folder to use the terminal.
      </p>
    )
  }

  const restart = () => {
    closeSession(folder)
    setEnded(false)
    setRun((value) => value + 1)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center justify-between border-b px-3 text-xs text-muted-foreground">
        {ended ? "Shell ended" : "Shell"}
        <Button variant="ghost" size="xs" onClick={restart}>
          <PlusIcon data-icon="inline-start" />
          New terminal
        </Button>
      </div>
      <div className="min-h-0 flex-1 p-2">
        <div ref={host} className="size-full overflow-hidden" />
      </div>
    </div>
  )
}
