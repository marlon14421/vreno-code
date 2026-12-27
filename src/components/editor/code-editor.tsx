/**
 * The text editor of the code mode. One editor shows the active file and keeps position and
 * undo history of all open files.
 */

import { useEffect, useRef, useState } from "react"

import { applyColors } from "@/components/editor/highlighter"
import {
  keepView,
  monaco,
  openModel,
  reload,
  save,
  viewOf,
} from "@/components/editor/monaco"
import { WriterPointer } from "@/components/editor/writer-pointer"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { backend } from "@/lib/api"
import { useEditor } from "@/lib/editor"
import { isRemote, relativePath } from "@/lib/format"
import { useApp } from "@/lib/store"
import type { EditorSettings } from "@/lib/types"

const WATCH_INTERVAL = 1500
const AUTO_SAVE_DELAY = 800
const FADE = 150
const MARK_TIME = 4000

function optionsFor(
  settings: EditorSettings
): monaco.editor.IEditorOptions & monaco.editor.IGlobalEditorOptions {
  const { autocomplete, typing } = settings
  return {
    fontSize: settings.fontSize,
    tabSize: settings.tabSize,
    wordWrap: settings.wordWrap ? "on" : "off",
    minimap: { enabled: settings.minimap, renderCharacters: false },
    cursorSmoothCaretAnimation: typing === "off" ? "off" : "on",
    cursorBlinking: typing === "off" ? "blink" : "smooth",
    smoothScrolling: typing !== "off",
    quickSuggestions: autocomplete
      ? { other: true, comments: false, strings: true }
      : false,
    suggestOnTriggerCharacters: autocomplete,
    wordBasedSuggestions: autocomplete ? "allDocuments" : "off",
    parameterHints: { enabled: autocomplete },
    acceptSuggestionOnEnter: "smart",
    tabCompletion: "on",
  }
}

export function reportSave(path: string, isForced = false) {
  return save(path, isForced).catch((error) => {
    toast.add({
      type: "error",
      title: "The file could not be saved",
      description: String(error),
    })
    return false
  })
}

function animateTyping(editor: monaco.editor.IStandaloneCodeEditor) {
  const letter = editor.createDecorationsCollection()
  let timer: ReturnType<typeof setTimeout> | undefined
  return editor.onDidChangeModelContent(({ changes, isFlush, isUndoing }) => {
    const isOn = useApp.getState().editorSettings.typing === "full"
    if (!isOn || isFlush || isUndoing || !editor.hasTextFocus()) return
    const typed = changes.filter(({ text }) => /^\S{1,2}$/.test(text))
    if (typed.length !== changes.length || typed.length > 20) return
    clearTimeout(timer)
    requestAnimationFrame(() => {
      letter.set(
        typed.map(({ range, text }) => ({
          range: new monaco.Range(
            range.startLineNumber,
            range.startColumn,
            range.startLineNumber,
            range.startColumn + Math.min(1, text.length)
          ),
          options: { inlineClassName: "typed-letter" },
        }))
      )
      timer = setTimeout(() => letter.clear(), FADE)
    })
  })
}

export function CodeEditor({
  root,
  path,
  isFocused,
}: {
  root: string
  path: string
  isFocused: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const [created, setCreated] =
    useState<monaco.editor.IStandaloneCodeEditor | null>(null)
  const shown = useRef<string | null>(null)
  const [problem, setProblem] = useState<{ path: string; text: string } | null>(
    null
  )
  const [isReady, setIsReady] = useState(false)
  const settings = useApp((state) => state.editorSettings)
  const jump = useEditor((state) => state.jump)
  const written = useEditor((state) => state.written)
  const file = useEditor((state) => state.files[path])
  const { theme, design } = useTheme()
  const rootRef = useRef(root)
  const focusedRef = useRef(isFocused)
  const reportRef = useRef<() => void>(() => {})

  useEffect(() => {
    rootRef.current = root
  }, [root])

  useEffect(() => {
    focusedRef.current = isFocused
    const view = editor.current
    if (!isFocused || !view?.getModel()) return
    reportRef.current()
    const { quietPath } = useEditor.getState()
    if (quietPath !== shown.current && !view.hasTextFocus()) view.focus()
  }, [isFocused])

  useEffect(() => {
    if (!host.current) return
    const created = monaco.editor.create(host.current, {
      model: null,
      automaticLayout: true,
      fontFamily:
        "Cascadia Code, JetBrains Mono, Consolas, SF Mono, Menlo, monospace",
      fontLigatures: true,
      lineHeight: 1.55,
      padding: { top: 10, bottom: 40 },
      scrollBeyondLastLine: false,
      renderLineHighlight: "all",
      bracketPairColorization: { enabled: false },
      guides: { indentation: true, bracketPairs: false },
      stickyScroll: { enabled: true, maxLineCount: 3 },
      linkedEditing: true,
      occurrencesHighlight: "singleFile",
      fixedOverflowWidgets: true,
      unicodeHighlight: { ambiguousCharacters: false },
      ...optionsFor(useApp.getState().editorSettings),
    })
    editor.current = created
    const report = () => {
      const position = created.getPosition()
      const model = created.getModel()
      const selection = created.getSelection()
      if (!position || !model || !focusedRef.current) return
      useEditor.setState({
        cursor: {
          line: position.lineNumber,
          column: position.column,
          selected: selection ? model.getValueInRange(selection).length : 0,
        },
        language: model.getLanguageId(),
      })
    }
    reportRef.current = report
    created.onDidChangeCursorSelection(report)
    created.onDidChangeModel(report)
    let autoSave: ReturnType<typeof setTimeout> | undefined
    created.onDidChangeModelContent(({ isFlush }) => {
      const current = shown.current
      if (isFlush || !current || !useApp.getState().editorSettings.autoSave) {
        return
      }
      clearTimeout(autoSave)
      autoSave = setTimeout(() => {
        const state = useEditor.getState().files[current]
        if (state?.isDirty && !state.hasConflict) void reportSave(current)
      }, AUTO_SAVE_DELAY)
    })
    animateTyping(created)
    setCreated(created)
    created.addAction({
      id: "vreno.save",
      label: "Save",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
      run: () => {
        if (shown.current) void reportSave(shown.current)
      },
    })
    created.addAction({
      id: "vreno.ask",
      label: "Add to AI Chat",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyL],
      contextMenuGroupId: "navigation",
      contextMenuOrder: 0,
      run: () => {
        const selection = created.getSelection()
        const current = shown.current
        if (!current) return
        const name = `@${relativePath(current, rootRef.current)}`
        const { startLineNumber: from, endLineNumber: to } = selection ?? {
          startLineNumber: 0,
          endLineNumber: 0,
        }
        const lines = from === to ? `line ${from}` : `lines ${from}-${to}`
        useApp
          .getState()
          .addToPrompt(
            selection?.isEmpty() === false ? `${name} (${lines}) ` : `${name} `
          )
      },
    })
    return () => {
      clearTimeout(autoSave)
      if (shown.current) keepView(shown.current, created.saveViewState())
      shown.current = null
      setCreated(null)
      created.dispose()
      editor.current = null
    }
  }, [])

  useEffect(() => {
    editor.current?.updateOptions(optionsFor(settings))
  }, [settings])

  useEffect(() => {
    void applyColors(settings.colors).then(() => setIsReady(true))
  }, [settings.colors, theme, design])

  useEffect(() => {
    let isCurrent = true
    openModel(root, path).then(
      (model) => {
        const view = editor.current
        if (!isCurrent || !view || model.isDisposed()) return
        if (shown.current && shown.current !== path) {
          keepView(shown.current, view.saveViewState())
        }
        setProblem(null)
        if (view.getModel() !== model) {
          view.setModel(model)
          view.restoreViewState(viewOf(path))
        }
        shown.current = path
        if (focusedRef.current && useEditor.getState().quietPath !== path) {
          view.focus()
        }
      },
      (error) => isCurrent && setProblem({ path, text: String(error) })
    )
    return () => {
      isCurrent = false
    }
  }, [root, path])

  useEffect(() => {
    editor.current?.updateOptions({ readOnly: file?.isReadOnly ?? false })
  }, [file?.isReadOnly])

  useEffect(() => {
    if (!jump || jump.path !== path) return
    void openModel(root, path).then(() => {
      editor.current?.revealLineInCenter(jump.line)
      editor.current?.setPosition({ lineNumber: jump.line, column: 1 })
      useEditor.setState({ jump: null })
    })
  }, [jump, root, path])

  useEffect(() => {
    if (!written || written.path !== path) return
    let isCurrent = true
    let marks: monaco.editor.IEditorDecorationsCollection | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    void openModel(root, path).then((model) => {
      const view = editor.current
      if (!isCurrent || !view || view.getModel() !== model) return
      const lines = written.lines.filter((line) => line <= model.getLineCount())
      if (lines.length === 0) return
      marks = view.createDecorationsCollection(
        lines.map((line) => ({
          range: new monaco.Range(line, 1, line, 1),
          options: { isWholeLine: true, className: "written-line" },
        }))
      )
      view.revealLineInCenterIfOutsideViewport(lines[0])
      timer = setTimeout(() => useEditor.setState({ written: null }), MARK_TIME)
    })
    return () => {
      isCurrent = false
      clearTimeout(timer)
      marks?.clear()
    }
  }, [written, root, path])

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {file?.hasConflict && <Conflict path={path} />}
      {created && <WriterPointer key={path} editor={created} path={path} />}
      <div
        ref={host}
        data-slot="code-editor"
        className={
          problem || !isReady ? "invisible min-h-0 flex-1" : "min-h-0 flex-1"
        }
      />
      {problem?.path === path ? (
        <p className="absolute inset-0 grid place-content-center p-6 text-center text-sm text-muted-foreground">
          {problem.text}
        </p>
      ) : (
        !isReady && <Spinner className="absolute top-4 left-4" />
      )}
    </div>
  )
}

function Conflict({ path }: { path: string }) {
  return (
    <div
      role="alert"
      className="mx-2 mb-1 flex flex-wrap items-center gap-2 rounded-2xl bg-muted py-2 pr-2 pl-4 text-xs"
    >
      <span className="flex-1">
        This file was changed outside the editor while you had unsaved changes.
      </span>
      <Button
        variant="outline"
        size="xs"
        onClick={() => void reload(path, true)}
      >
        Load the new version
      </Button>
      <Button size="xs" onClick={() => void reportSave(path, true)}>
        Save mine
      </Button>
    </div>
  )
}

export function useWatchedFiles(root: string, paths: string[]) {
  const revision = useEditor((state) => state.revision)
  const key = paths.join("\n")

  useEffect(() => {
    if (!isRemote(root)) return
    for (const path of key.split("\n").filter(Boolean)) void reload(path)
  }, [root, key, revision])

  useEffect(() => {
    const open = key.split("\n").filter(Boolean)
    if (isRemote(root) || open.length === 0) return
    let known: string[] | null = null
    const look = async () => {
      if (document.hidden) return
      const times = await backend.fileTimes(root, open).catch(() => null)
      if (!times) return
      times.forEach((time, index) => {
        if (known === null || known[index] !== time) void reload(open[index])
      })
      known = times
    }
    void look()
    const timer = setInterval(() => void look(), WATCH_INTERVAL)
    return () => clearInterval(timer)
  }, [root, key])
}
