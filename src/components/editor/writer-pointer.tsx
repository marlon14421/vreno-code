/**
 * Pointer of the AI inside the editor, with the name of the model above it. It moves along
 * while the AI Tracker plays a change.
 */

import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { MousePointer2Icon } from "lucide-react"

import { monaco } from "@/components/editor/monaco"
import { ModelIcon } from "@/components/providers/model-icon"
import { useEditor } from "@/lib/editor"

const LEAVE_AFTER = 1500
const TAG_WIDTH = 220

export function WriterPointer({
  editor,
  path,
}: {
  editor: monaco.editor.IStandaloneCodeEditor
  path: string
}) {
  const writer = useEditor((state) => state.writer)
  const author = useEditor((state) => state.author)
  const [node] = useState(() => {
    const element = document.createElement("div")
    element.className = "ai-pointer"
    return element
  })
  const [look, setLook] = useState({ isLeft: false, isBelow: false })
  const place = useRef<monaco.IPosition | null>(null)

  useEffect(() => {
    const widget: monaco.editor.IContentWidget = {
      getId: () => "vreno.writer",
      getDomNode: () => node,
      getPosition: () =>
        place.current && {
          position: place.current,
          preference: [monaco.editor.ContentWidgetPositionPreference.EXACT],
        },
    }
    editor.addContentWidget(widget)
    const stop = useEditor.subscribe(({ writer: next }, { writer: before }) => {
      if (next === before) return
      const model = editor.getModel()
      place.current =
        next?.path === path && model
          ? model.validatePosition({
              lineNumber: next.line,
              column: next.column,
            })
          : null
      if (place.current) {
        editor.revealPositionInCenterIfOutsideViewport(place.current)
        const left = editor.getScrolledVisiblePosition(place.current)?.left ?? 0
        const isLeft = left > editor.getLayoutInfo().width - TAG_WIDTH
        const first = editor.getVisibleRanges()[0]?.startLineNumber ?? 1
        const isBelow = place.current.lineNumber <= first
        setLook((known) =>
          known.isLeft === isLeft && known.isBelow === isBelow
            ? known
            : { isLeft, isBelow }
        )
      }
      editor.layoutContentWidget(widget)
    })
    return () => {
      stop()
      editor.removeContentWidget(widget)
    }
  }, [editor, node, path])

  useEffect(() => {
    if (!writer) return
    const timer = setTimeout(
      () => useEditor.setState({ writer: null }),
      LEAVE_AFTER
    )
    return () => clearTimeout(timer)
  }, [writer])

  return createPortal(
    <>
      <span
        className="ai-pointer-caret"
        data-moving={writer?.isMoving ?? false}
      />
      <MousePointer2Icon className="ai-pointer-arrow" />
      {author && (
        <span
          className="ai-pointer-tag"
          data-left={look.isLeft}
          data-below={look.isBelow}
        >
          <ModelIcon
            model={author.modelName}
            providerId={author.providerId}
            className="size-3.5"
          />
          {author.modelName}
        </span>
      )}
    </>,
    node
  )
}
