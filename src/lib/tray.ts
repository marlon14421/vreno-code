/**
 * Connects the icon next to the clock with the interface: it gets the current state for its
 * menu, and the entries of the menu are carried out here.
 */

import { isTauri } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"

import { backend } from "@/lib/api"
import { AUTO } from "@/lib/auto"
import { unsavedFiles, useEditor } from "@/lib/editor"
import { currentSelection, isRunning, useApp } from "@/lib/store"
import { count } from "@/lib/transcript"
import type { TrayInfo } from "@/lib/types"
import { useUpdates } from "@/lib/updates"

const DELAY = 300

function modelLine() {
  const state = useApp.getState()
  const { providerId, config } = currentSelection(state)
  if (!providerId) return "No model chosen"
  if (providerId === AUTO) return "Model: Auto"
  const model = state.catalogs[providerId]?.models.find(
    ({ id }) => id === config.model
  )
  const provider = state.providers.find(({ id }) => id === providerId)
  const limits = state.limits[providerId]
  const parts = [`Model: ${model?.name ?? provider?.name ?? providerId}`]
  if (limits?.fiveHour) {
    parts.push(`5-hour limit ${Math.round(limits.fiveHour.percent)} %`)
  }
  if (limits?.weekly) {
    parts.push(`weekly limit ${Math.round(limits.weekly.percent)} %`)
  }
  return parts.join(", ")
}

function trayInfo(): TrayInfo {
  const state = useApp.getState()
  const updates = useUpdates.getState()
  const working = state.chats.filter(({ id }) => isRunning(state, id)).length
  const verb = working === 1 ? "is" : "are"
  return {
    status: working
      ? `${count(working, "agent")} ${verb} working`
      : "No agent is working",
    model: modelLine(),
    update:
      updates.state === "ready"
        ? `Restart and update to ${updates.version}`
        : "Check for updates",
    unsaved: unsavedFiles().length > 0,
    background: state.settings.keepRunning,
  }
}

function carryOut(entry: string, onUnsaved: () => void) {
  const app = useApp.getState()
  if (entry === "chat") app.newChat()
  else if (entry === "settings") app.openSettings()
  else if (entry === "news") useApp.setState({ newsOpen: true })
  else if (entry === "unsaved") onUnsaved()
  else if (entry === "updates") {
    const updates = useUpdates.getState()
    app.openSettings("about")
    void (updates.state === "ready" ? updates.install() : updates.find())
  }
}

export function connectTray(onUnsaved: () => void) {
  if (!isTauri()) return () => {}
  let sent = ""
  let timer: ReturnType<typeof setTimeout> | undefined
  const send = () => {
    timer = undefined
    if (!useApp.getState().ready) return
    const info = trayInfo()
    const text = JSON.stringify(info)
    if (text === sent) return
    sent = text
    backend.updateTray(info).catch(() => {
      sent = ""
    })
  }
  const plan = () => {
    timer ??= setTimeout(send, DELAY)
  }
  plan()
  const stops = [
    useApp.subscribe(plan),
    useEditor.subscribe(plan),
    useUpdates.subscribe(plan),
  ]
  const listening = listen<string>("tray", ({ payload }) =>
    carryOut(payload, onUnsaved)
  )
  return () => {
    clearTimeout(timer)
    for (const stop of stops) stop()
    void listening.then((stop) => stop())
  }
}
