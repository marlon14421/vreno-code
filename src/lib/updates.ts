/**
 * Automatic updates from GitHub Releases. A new version is downloaded in the background and
 * its signature is checked. It is only installed when the user restarts the app, so running
 * agents are never interrupted.
 */

import { isTauri } from "@tauri-apps/api/core"
import { relaunch } from "@tauri-apps/plugin-process"
import { check, type Update } from "@tauri-apps/plugin-updater"
import { create } from "zustand"

import { useApp } from "@/lib/store"

const FIRST_CHECK = 5_000
const NOT_BUILT_YET = /found in the response `platforms` object/
const INTERVAL = 6 * 60 * 60 * 1000

type State = "idle" | "checking" | "current" | "loading" | "ready" | "failed"

interface Updates {
  state: State
  version: string | null
  percent: number
  error: string | null
  find(): Promise<void>
  install(): Promise<void>
}

let update: Update | null = null

export const useUpdates = create<Updates>((set, get) => ({
  state: "idle",
  version: null,
  percent: 0,
  error: null,

  async find() {
    if (["checking", "loading", "ready"].includes(get().state)) return
    set({ state: "checking", error: null })
    try {
      update = await check()
      if (!update) {
        set({ state: "current" })
        return
      }
      set({ state: "loading", version: update.version, percent: 0 })
      let size = 0
      let done = 0
      await update.download((event) => {
        if (event.event === "Started") size = event.data.contentLength ?? 0
        if (event.event !== "Progress") return
        done += event.data.chunkLength
        const percent = size ? Math.floor((done / size) * 100) : 0
        if (percent !== get().percent) set({ percent })
      })
      set({ state: "ready" })
    } catch (error) {
      if (NOT_BUILT_YET.test(String(error))) set({ state: "current" })
      else set({ state: "failed", error: String(error) })
    }
  },

  async install() {
    if (!update || get().state !== "ready") return
    try {
      await update.install()
      await relaunch()
    } catch (error) {
      set({ state: "failed", error: String(error) })
    }
  },
}))

export function watchUpdates() {
  if (import.meta.env.DEV || !isTauri()) return () => {}
  const look = () => {
    if (useApp.getState().settings.autoUpdate) void useUpdates.getState().find()
  }
  const first = setTimeout(look, FIRST_CHECK)
  const repeated = setInterval(look, INTERVAL)
  return () => {
    clearTimeout(first)
    clearInterval(repeated)
  }
}
