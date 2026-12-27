/**
 * Compares a file with its last commit. The right side is the open file and can be edited.
 */

import { useEffect, useRef, useState } from "react"
import { Columns2Icon, XIcon } from "lucide-react"

import { reportSave } from "@/components/editor/code-editor"
import { applyColors } from "@/components/editor/highlighter"
import { monaco, openModel } from "@/components/editor/monaco"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { backend } from "@/lib/api"
import { useEditor } from "@/lib/editor"
import { relativePath } from "@/lib/format"
import { useApp } from "@/lib/store"

export function DiffEditor({ root, path }: { root: string; path: string }) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<monaco.editor.IStandaloneDiffEditor | null>(null)
  const settings = useApp((state) => state.editorSettings)
  const { theme, design } = useTheme()
  const [isSplit, setIsSplit] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!host.current) return
    const { fontSize, wordWrap } = useApp.getState().editorSettings
    const editor = monaco.editor.createDiffEditor(host.current, {
      automaticLayout: true,
      fontSize,
      wordWrap: wordWrap ? "on" : "off",
      fontFamily:
        "Cascadia Code, JetBrains Mono, Consolas, SF Mono, Menlo, monospace",
      lineHeight: 1.55,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      renderSideBySide: false,
      useInlineViewWhenSpaceIsLimited: false,
      hideUnchangedRegions: { enabled: true },
    })
    view.current = editor
    editor.getModifiedEditor().addAction({
      id: "vreno.save",
      label: "Save",
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS],
      run: () => void reportSave(path),
    })
    let original: monaco.editor.ITextModel | undefined
    let isCurrent = true
    Promise.all([
      openModel(root, path),
      backend.gitOriginal(root, relativePath(path, root)),
    ]).then(
      ([modified, text]) => {
        if (!isCurrent) return
        original = monaco.editor.createModel(text, modified.getLanguageId())
        original.setEOL(
          modified.getEOL() === "\r\n"
            ? monaco.editor.EndOfLineSequence.CRLF
            : monaco.editor.EndOfLineSequence.LF
        )
        editor.setModel({ original, modified })
      },
      (reason) => isCurrent && setError(String(reason))
    )
    return () => {
      isCurrent = false
      view.current = null
      editor.dispose()
      original?.dispose()
    }
  }, [root, path])

  useEffect(() => {
    void applyColors(settings.colors)
  }, [settings.colors, theme, design])

  useEffect(() => {
    view.current?.updateOptions({ renderSideBySide: isSplit })
  }, [isSplit])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1 pr-2 pb-1 pl-5 text-xs text-muted-foreground">
        <span className="flex-1 truncate">
          {error ?? "Changes since the last commit"}
        </span>
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={isSplit}
          onClick={() => setIsSplit(!isSplit)}
        >
          <Columns2Icon data-icon="inline-start" />
          Side by side
        </Button>
        <Button
          variant="ghost"
          size="xs"
          onClick={() => useEditor.setState({ diff: null })}
        >
          <XIcon data-icon="inline-start" />
          Back to the file
        </Button>
      </div>
      <div ref={host} data-slot="code-editor" className="min-h-0 flex-1" />
    </div>
  )
}
