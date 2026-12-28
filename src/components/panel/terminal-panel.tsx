/**
 * Interactive terminals in the project folder, each in its own tab. They keep running in the
 * background when the user switches tabs or chats and are shared by all chats of a folder.
 */

import { type ReactNode, useEffect, useRef } from "react"
import { PlusIcon, XIcon } from "lucide-react"
import { FitAddon } from "@xterm/addon-fit"
import { type ITheme, Terminal } from "@xterm/xterm"

import "@xterm/xterm/css/xterm.css"

import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { backend } from "@/lib/api"
import { cssColor } from "@/lib/css-color"
import { useApp } from "@/lib/store"
import {
  addTab,
  changeTabs,
  endTab,
  NO_TABS,
  removeTab,
  type TerminalTab,
  useTerminalTabs,
} from "@/lib/terminal-tabs"
import { cn } from "@/lib/utils"

interface Session {
  terminal: Terminal
  fit: FitAddon
  element: HTMLDivElement
}

/** Running terminals by the id of their tab. */
const sessions = new Map<string, Session>()

const LIGHT: ITheme = {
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
  const isDark = document.documentElement.classList.contains("dark")
  const foreground = cssColor("--sidebar-foreground")
  const background = cssColor("--sidebar")
  return {
    ...(isDark ? {} : LIGHT),
    // Fully transparent, so the terminal is no dark box on designs with a picture behind.
    // The color itself still counts for text that swaps its colors.
    background: `${background.slice(0, 7)}00`,
    foreground,
    cursor: foreground,
    cursorAccent: background,
    selectionBackground: cssColor("--terminal-selection"),
  }
}

function createSession(id: string, folder: string): Session {
  const terminal = new Terminal({
    allowTransparency: true,
    cursorBlink: true,
    fontFamily: "Cascadia Mono, Consolas, SF Mono, Menlo, monospace",
    scrollback: 5000,
  })
  const fit = new FitAddon()
  terminal.loadAddon(fit)
  const session = { terminal, fit, element: document.createElement("div") }
  session.element.className = "size-full"
  const end = (message: string) => {
    if (!sessions.has(id)) return
    terminal.write(`\r\n\x1b[2m${message}\x1b[0m\r\n`)
    changeTabs(folder, (tabs) => endTab(tabs, id))
  }
  terminal.onData((data) => void backend.terminal.write(id, data))
  terminal.onResize(
    ({ cols, rows }) => void backend.terminal.resize(id, cols, rows)
  )
  requestAnimationFrame(() => {
    if (!sessions.has(id)) return
    backend.terminal
      .open(
        id,
        folder,
        { cols: terminal.cols, rows: terminal.rows },
        (bytes) => {
          if (!sessions.has(id)) return
          if (bytes.length) terminal.write(bytes)
          else end("The shell has ended.")
        }
      )
      .then(() => {
        // The tab was closed while its shell was still starting.
        if (!sessions.has(id)) void backend.terminal.close(id)
      })
      .catch((error) => end(String(error)))
  })
  sessions.set(id, session)
  return session
}

function openTerminal(folder: string) {
  changeTabs(folder, (tabs) => addTab(tabs, crypto.randomUUID()))
}

function closeTerminal(folder: string, id: string) {
  const session = sessions.get(id)
  sessions.delete(id)
  changeTabs(folder, (tabs) => removeTab(tabs, id))
  void backend.terminal.close(id)
  session?.terminal.dispose()
}

export function TerminalPanel({
  folder,
  actions,
}: {
  folder: string | null
  actions?: ReactNode
}) {
  const { tabs, active } = useTerminalTabs(
    (state) => state[folder ?? ""] ?? NO_TABS
  )

  useEffect(() => {
    if (!folder) return
    const known = useTerminalTabs.getState()[folder]
    if (!known?.tabs.length) openTerminal(folder)
  }, [folder])

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center gap-1 px-2">
        {folder && <TabBar folder={folder} tabs={tabs} active={active} />}
        {actions && <div className="ml-auto flex shrink-0">{actions}</div>}
      </div>
      {folder && active ? (
        <Screen key={active} id={active} folder={folder} />
      ) : (
        <p className="px-3.5 py-2 text-xs text-muted-foreground">
          {folder
            ? "No terminal is open. Start one with the plus."
            : "Open a folder to use the terminal."}
        </p>
      )}
    </div>
  )
}

function TabBar({
  folder,
  tabs,
  active,
}: {
  folder: string
  tabs: TerminalTab[]
  active: string | null
}) {
  return (
    <>
      <div
        role="tablist"
        aria-label="Terminals"
        className="flex min-w-0 [scrollbar-width:none] items-center gap-1 overflow-x-auto overflow-y-hidden"
        onWheel={(event) => {
          event.currentTarget.scrollLeft += event.deltaY
        }}
        onKeyDown={(event) => {
          if (event.key === "Delete" && active) closeTerminal(folder, active)
        }}
      >
        {tabs.map(({ id, number, hasEnded }) => {
          const isActive = id === active
          const label = `Terminal ${number}`
          return (
            <div
              key={id}
              ref={(tab) => {
                if (isActive) tab?.scrollIntoView({ block: "nearest" })
              }}
              className={cn(
                "group/tab flex h-7 shrink-0 items-center rounded-lg pr-1 text-xs",
                isActive
                  ? "bg-(--selected) font-medium"
                  : "text-muted-foreground hover:bg-(--fill) hover:text-foreground"
              )}
              onAuxClick={(event) =>
                event.button === 1 && closeTerminal(folder, id)
              }
            >
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                title={hasEnded ? `${label} has ended` : undefined}
                className={cn(
                  "h-full rounded-lg pr-1 pl-2.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  hasEnded && "line-through opacity-60"
                )}
                onClick={() =>
                  changeTabs(folder, (state) => ({ ...state, active: id }))
                }
              >
                {label}
              </button>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={`Close ${label}`}
                className="size-5"
                onClick={() => closeTerminal(folder, id)}
              >
                <XIcon
                  className={cn(
                    "size-3",
                    !isActive && "opacity-0 group-hover/tab:opacity-100"
                  )}
                />
              </Button>
            </div>
          )
        })}
      </div>
      <Button
        variant="ghost"
        size="icon-xs"
        className="shrink-0 text-muted-foreground"
        aria-label="New terminal"
        title="New terminal"
        onClick={() => openTerminal(folder)}
      >
        <PlusIcon />
      </Button>
    </>
  )
}

function Screen({ id, folder }: { id: string; folder: string }) {
  const host = useRef<HTMLDivElement>(null)
  const { theme, design } = useTheme()
  const fontSize = useApp((state) => state.settings.terminalFontSize)

  useEffect(() => {
    const parent = host.current
    if (!parent) return
    const known = sessions.get(id)
    const session = known ?? createSession(id, folder)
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
  }, [id, folder])

  useEffect(() => {
    const session = sessions.get(id)
    if (!session) return
    session.terminal.options.theme = themeNow()
    session.terminal.options.fontSize = fontSize
    session.fit.fit()
  }, [id, theme, design, fontSize])

  return (
    <div className="min-h-0 flex-1 px-3.5 pb-2.5">
      <div ref={host} className="size-full overflow-hidden" />
    </div>
  )
}
