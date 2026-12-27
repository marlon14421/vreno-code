/**
 * Editor engine: language workers, one text model per open file, saving and reloading.
 */

import * as monaco from "monaco-editor"
import EditorWorker from "monaco-editor/editor/editor.worker.js?worker"
import CssWorker from "monaco-editor/language/css/css.worker.js?worker"
import HtmlWorker from "monaco-editor/language/html/html.worker.js?worker"
import JsonWorker from "monaco-editor/language/json/json.worker.js?worker"
import TypeScriptWorker from "monaco-editor/language/typescript/ts.worker.js?worker"

import { registerLanguages } from "@/components/editor/highlighter"
import { type Play, playWriting } from "@/components/editor/live-writing"
import { backend } from "@/lib/api"
import { isShown, useEditor } from "@/lib/editor"
import { isRemote } from "@/lib/format"
import { useApp } from "@/lib/store"
import { linesBefore, newLines } from "@/lib/tracker"
import type { ProjectFile } from "@/lib/types"

const CHANGED = "changed-on-disk"
const SCRIPT = /\.(tsx?|jsx?|mts|cts|mjs|cjs)$/
const MAX_PROJECT_FILES = 400
const MAX_FILE_LENGTH = 200_000

interface OpenFile {
  root: string
  model: monaco.editor.ITextModel
  stamp: string
  savedVersion: number
  isWritable: boolean
}

const files = new Map<string, OpenFile>()
const loading = new Map<string, Promise<monaco.editor.ITextModel>>()
const views = new Map<string, monaco.editor.ICodeEditorViewState>()
const knownProjects = new Set<string>()
const saving = new Map<string, Promise<boolean>>()
const playing = new Map<string, Play>()
const waiting = new Set<string>()
const missed = new Set<string>()

self.MonacoEnvironment = {
  getWorker(_id, label) {
    if (label === "json") return new JsonWorker()
    if (["css", "scss", "less"].includes(label)) return new CssWorker()
    if (["html", "handlebars", "razor"].includes(label)) return new HtmlWorker()
    if (["typescript", "javascript"].includes(label)) {
      return new TypeScriptWorker()
    }
    return new EditorWorker()
  },
}

function setUp() {
  const { typescript, json, css } = monaco
  for (const defaults of [
    typescript.typescriptDefaults,
    typescript.javascriptDefaults,
  ]) {
    defaults.setCompilerOptions({
      target: typescript.ScriptTarget.ESNext,
      module: typescript.ModuleKind.ESNext,
      moduleResolution: typescript.ModuleResolutionKind.NodeJs,
      jsx: typescript.JsxEmit.Preserve,
      allowJs: true,
      allowNonTsExtensions: true,
      esModuleInterop: true,
    })
    defaults.setDiagnosticsOptions({
      noSemanticValidation: true,
      noSuggestionDiagnostics: true,
    })
    defaults.setEagerModelSync(true)
  }
  json.jsonDefaults.setModeConfiguration({
    ...json.jsonDefaults.modeConfiguration,
    tokens: false,
  })
  json.jsonDefaults.setDiagnosticsOptions({
    validate: true,
    allowComments: true,
    trailingCommas: "ignore",
    comments: "ignore",
  })
  for (const defaults of [
    css.cssDefaults,
    css.scssDefaults,
    css.lessDefaults,
  ]) {
    const lint: object = { unknownAtRules: "ignore" }
    defaults.setOptions({ validate: true, lint })
  }
  registerLanguages()
}

setUp()

function uriOf(path: string) {
  return isRemote(path)
    ? monaco.Uri.from({
        scheme: "file",
        path: path.replace(/^ssh:\/\//, "/ssh/"),
      })
    : monaco.Uri.file(path)
}

function watchModel(path: string, file: OpenFile) {
  file.model.onDidChangeContent(() => {
    if (playing.has(path) || waiting.has(path)) return
    useEditor.getState().mark(path, {
      isDirty: file.model.getAlternativeVersionId() !== file.savedVersion,
    })
  })
}

function remember(
  root: string,
  path: string,
  text: string,
  stamp: string,
  isWritable: boolean
) {
  const uri = uriOf(path)
  monaco.editor.getModel(uri)?.dispose()
  const model = monaco.editor.createModel(text, undefined, uri)
  const file = {
    root,
    model,
    stamp,
    isWritable,
    savedVersion: model.getAlternativeVersionId(),
  }
  files.set(path, file)
  watchModel(path, file)
  useEditor.getState().mark(path, {
    isDirty: false,
    hasConflict: false,
    isReadOnly: !isWritable,
  })
  if (SCRIPT.test(path)) void learnProject(root)
  return model
}

export function openModel(root: string, path: string) {
  const known = files.get(path)
  if (known) return Promise.resolve(known.model)
  const pending = loading.get(path)
  if (pending) return pending
  const load = backend
    .readFile(root, path)
    .then(({ text, stamp, writable }) =>
      remember(root, path, text, stamp, writable)
    )
    .finally(() => loading.delete(path))
  loading.set(path, load)
  return load
}

export function closeModel(path: string) {
  playing.get(path)?.finish()
  missed.delete(path)
  waiting.delete(path)
  files.get(path)?.model.dispose()
  files.delete(path)
  views.delete(path)
  useEditor.getState().forget(path)
}

export function moveModels(from: string, to: string) {
  for (const [path, { root, model, stamp, isWritable }] of [...files]) {
    const rest = path.slice(from.length)
    if (!path.startsWith(from) || (rest && !/^[\\/]/.test(rest))) continue
    playing.get(path)?.finish()
    const text = model.getValue(undefined, true)
    const isDirty = useEditor.getState().files[path]?.isDirty ?? false
    closeModel(path)
    remember(root, to + rest, text, stamp, isWritable)
    const moved = files.get(to + rest)
    if (isDirty && moved) {
      moved.savedVersion = -1
      useEditor.getState().mark(to + rest, { isDirty: true })
    }
  }
}

async function write(path: string, isForced: boolean) {
  const file = files.get(path)
  if (!file || !file.isWritable) return false
  playing.get(path)?.finish()
  const version = file.model.getAlternativeVersionId()
  const text = file.model.getValue(undefined, true)
  try {
    file.stamp = await backend.writeFile(
      file.root,
      path,
      text,
      isForced ? null : file.stamp
    )
  } catch (error) {
    if (String(error) !== CHANGED) throw error
    useEditor.getState().mark(path, { hasConflict: true })
    return false
  }
  file.savedVersion = version
  useEditor.getState().mark(path, {
    isDirty: file.model.getAlternativeVersionId() !== version,
    hasConflict: false,
  })
  return true
}

export function save(path: string, isForced = false): Promise<boolean> {
  const before = saving.get(path) ?? Promise.resolve(true)
  const next = before.catch(() => false).then(() => write(path, isForced))
  saving.set(path, next)
  void next
    .finally(() => saving.get(path) === next && saving.delete(path))
    .catch(() => undefined)
  return next
}

export async function reload(path: string, isForced = false, isLive = false) {
  const file = files.get(path)
  if (!file || saving.has(path) || waiting.has(path)) return
  const running = playing.get(path)
  if (running) {
    missed.add(path)
    return running.done
  }
  let fresh
  try {
    fresh = await backend.readFile(file.root, path)
  } catch {
    file.savedVersion = -1
    useEditor.getState().mark(path, { isDirty: true })
    return
  }
  if (files.get(path) !== file || saving.has(path)) return
  if (playing.has(path) || waiting.has(path)) {
    missed.add(path)
    return
  }
  if (fresh.stamp === file.stamp && !isForced) return
  if (useEditor.getState().files[path]?.isDirty && !isForced) {
    useEditor.getState().mark(path, { hasConflict: true })
    return
  }
  const { model } = file
  const before = model.getLinesContent()
  const lines = fresh.text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)
  file.stamp = fresh.stamp
  file.isWritable = fresh.writable
  const { isTracking } = useEditor.getState()
  if ((isTracking || isLive) && isShown(file.root, path) && canPlay()) {
    await startPlaying(path, file, lines)
  } else {
    model.pushStackElement()
    model.pushEditOperations(
      [],
      [{ range: model.getFullModelRange(), text: fresh.text }],
      () => null
    )
    model.pushStackElement()
    markSaved(path, file)
    if (!isTracking || model.isDisposed()) return
    const added = newLines(before, model.getLinesContent())
    if (added.length) useEditor.setState({ written: { path, lines: added } })
  }
}

function markSaved(path: string, file: OpenFile) {
  if (files.get(path) !== file) return
  file.savedVersion = file.model.getAlternativeVersionId()
  useEditor.getState().mark(path, {
    isDirty: false,
    hasConflict: false,
    isReadOnly: !file.isWritable,
  })
}

function canPlay() {
  return !document.hidden && useApp.getState().editorSettings.typing !== "off"
}

async function startPlaying(path: string, file: OpenFile, lines: string[]) {
  const added = newLines(file.model.getLinesContent(), lines)
  const play = playWriting(path, file.model, lines, () => {
    playing.delete(path)
    markSaved(path, file)
  })
  playing.set(path, play)
  useEditor.getState().mark(path, { isReadOnly: true })
  await play.done
  if (files.get(path) !== file) return
  if (added.length) useEditor.setState({ written: { path, lines: added } })
  if (missed.delete(path)) await reload(path, false, true)
}

export function isOpen(path: string) {
  return files.has(path)
}

export function hurryWriting() {
  for (const play of playing.values()) play.hurry()
}

export async function openAsBefore(root: string, path: string, diff: string) {
  const model = await openModel(root, path)
  const file = files.get(path)
  const lines = model.getLinesContent()
  const before = canPlay() ? linesBefore(lines, diff) : null
  if (!file || !before) return null
  waiting.add(path)
  model.setValue(before.join(model.getEOL()))
  return () => {
    waiting.delete(path)
    if (model.isDisposed()) return Promise.resolve()
    return startPlaying(path, file, lines)
  }
}

export function keepView(
  path: string,
  view: monaco.editor.ICodeEditorViewState | null
) {
  if (view && files.has(path)) views.set(path, view)
}

export function viewOf(path: string) {
  return views.get(path) ?? null
}

async function learnProject(root: string) {
  if (knownProjects.has(root) || isRemote(root)) return
  knownProjects.add(root)
  const { typescriptDefaults, javascriptDefaults } = monaco.typescript
  await learnPaths(root)
  const all = await backend.projectFiles(root).catch((): ProjectFile[] => [])
  const scripts = all
    .filter(({ path, isFolder }) => !isFolder && SCRIPT.test(path))
    .slice(0, MAX_PROJECT_FILES)
  for (const { path } of scripts) {
    const full = `${root.replace(/[\\/]$/, "")}/${path}`
    const file = await backend.readFile(root, full).catch(() => null)
    if (!file || file.text.length > MAX_FILE_LENGTH) continue
    const uri = uriOf(full).toString()
    typescriptDefaults.addExtraLib(file.text, uri)
    javascriptDefaults.addExtraLib(file.text, uri)
  }
}

async function learnPaths(root: string) {
  for (const name of ["tsconfig.json", "tsconfig.app.json", "jsconfig.json"]) {
    const file = await backend
      .readFile(root, `${root.replace(/[\\/]$/, "")}/${name}`)
      .catch(() => null)
    const paths = /"paths"\s*:\s*(\{[^}]*\})/.exec(file?.text ?? "")?.[1]
    if (!paths) continue
    try {
      const found = JSON.parse(paths.replace(/,\s*\}/, "}")) as Record<
        string,
        string[]
      >
      for (const defaults of [
        monaco.typescript.typescriptDefaults,
        monaco.typescript.javascriptDefaults,
      ]) {
        defaults.setCompilerOptions({
          ...defaults.getCompilerOptions(),
          baseUrl: uriOf(root).toString(),
          paths: found,
        })
      }
      return
    } catch {
      continue
    }
  }
}

export { monaco }
