/**
 * State of the code mode: open files, unsaved changes and files that changed on disk. The
 * text itself lives in the editor models, see `components/editor/monaco.ts`.
 */

import { create } from "zustand"

import { currentFolder, saveStateSoon, useApp } from "@/lib/store"
import { NO_LAYOUT, openTab, panesOf } from "@/lib/split"
import type { FileLayout } from "@/lib/types"

export interface FileState {
  isDirty: boolean
  isReadOnly: boolean
  hasConflict: boolean
}

interface EditorState {
  files: Record<string, FileState>
  cursor: { line: number; column: number; selected: number } | null
  language: string | null
  revision: number
  quickOpen: boolean
  diff: string | null
  jump: { path: string; line: number } | null
  isTracking: boolean
  quietPath: string | null
  author: { modelName: string; providerId: string } | null
  writer: {
    path: string
    line: number
    column: number
    isMoving: boolean
  } | null
  written: { path: string; lines: number[] } | null
  mark(path: string, changes: Partial<FileState>): void
  forget(path: string): void
  refresh(): void
}

const NEW_FILE: FileState = {
  isDirty: false,
  isReadOnly: false,
  hasConflict: false,
}

export const useEditor = create<EditorState>((set) => ({
  files: {},
  cursor: null,
  language: null,
  revision: 0,
  quickOpen: false,
  diff: null,
  jump: null,
  isTracking: false,
  quietPath: null,
  author: null,
  writer: null,
  written: null,

  mark(path, changes) {
    set((state) => {
      const known = state.files[path] ?? NEW_FILE
      const next = { ...known, ...changes }
      const isSame =
        state.files[path] !== undefined &&
        known.isDirty === next.isDirty &&
        known.isReadOnly === next.isReadOnly &&
        known.hasConflict === next.hasConflict
      return isSame ? state : { files: { ...state.files, [path]: next } }
    })
  },

  forget(path) {
    set((state) => {
      const files = { ...state.files }
      delete files[path]
      return { files }
    })
  },

  refresh() {
    set((state) => ({ revision: state.revision + 1 }))
  },
}))

export function layoutOf(root: string | null) {
  return (root && useApp.getState().openFiles[root]) || NO_LAYOUT
}

export function setLayout(root: string, layout: FileLayout) {
  useApp.setState((state) => ({
    openFiles: { ...state.openFiles, [root]: layout },
  }))
  saveStateSoon()
}

export function isShown(root: string, path: string) {
  return panesOf(layoutOf(root).root).some(({ active }) => active === path)
}

export function openInEditor(path: string, line?: number, isDiff = false) {
  const state = useApp.getState()
  const root = currentFolder(state)
  if (!root) return
  useEditor.setState({ diff: isDiff ? path : null, quietPath: null })
  setLayout(root, openTab(layoutOf(root), path))
  if (line) useEditor.setState({ jump: { path, line } })
  if (state.mode !== "code") state.setMode("code")
}

export function unsavedFiles() {
  return Object.entries(useEditor.getState().files)
    .filter(([, file]) => file.isDirty)
    .map(([path]) => path)
}

export function joinPath(folder: string, name: string) {
  const separator =
    folder.includes("\\") && !folder.startsWith("ssh://") ? "\\" : "/"
  return `${folder.replace(/[\\/]$/, "")}${separator}${name}`
}

export function fullPath(root: string, relative: string) {
  const isWindows = root.includes("\\") && !root.startsWith("ssh://")
  return joinPath(root, isWindows ? relative.replaceAll("/", "\\") : relative)
}

export function parentOf(path: string) {
  return path.replace(/[\\/][^\\/]*$/, "")
}
