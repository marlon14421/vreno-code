/**
 * Plays the change of a file as if somebody types it: old text is deleted and new text appears
 * letter by letter. Every change of one play is a single step for undo.
 */

import type { editor } from "monaco-editor"

import { useEditor } from "@/lib/editor"
import { typingSteps } from "@/lib/tracker"

const TICK = 24
const LETTERS_PER_SECOND = 70
const SHORTEST = 700
const LONGEST = 7000
const MOVE_TIME = 380
const HURRY = 4

export interface Play {
  done: Promise<void>
  finish(): void
  hurry(): void
}

export function playWriting(
  path: string,
  model: editor.ITextModel,
  lines: string[],
  onDone: () => void
): Play {
  const steps = typingSteps(model.getLinesContent(), lines)
  const letters = steps.reduce(
    (sum, { removed, text }) =>
      sum + Math.min(removed.length, 40) + text.length,
    0
  )
  const time = Math.min(
    LONGEST,
    Math.max(SHORTEST, (letters / LETTERS_PER_SECOND) * 1000)
  )
  const speed = letters / time
  const eol = model.getEOL()
  const starts = steps.map(({ line, column }) =>
    model.getOffsetAt({ lineNumber: line + 1, column: column + 1 })
  )
  const normal = (text: string) => text.replaceAll("\n", eol)
  let rate = 1
  let index = 0
  let removedOf = 0
  let typedOf = 0
  let offset = 0
  let pause = MOVE_TIME
  let last = performance.now()
  let isOver = false
  let resolve = () => {}
  const done = new Promise<void>((next) => {
    resolve = next
  })

  const replace = (from: number, to: number, text: string) => {
    const [start, end] = [model.getPositionAt(from), model.getPositionAt(to)]
    model.pushEditOperations(
      [],
      [
        {
          range: {
            startLineNumber: start.lineNumber,
            startColumn: start.column,
            endLineNumber: end.lineNumber,
            endColumn: end.column,
          },
          text,
        },
      ],
      () => null
    )
  }

  const point = (at: number, isMoving: boolean) => {
    const { lineNumber: line, column } = model.getPositionAt(at)
    useEditor.setState({ writer: { path, line, column, isMoving } })
  }

  const finish = () => {
    if (isOver) return
    isOver = true
    clearInterval(timer)
    if (!model.isDisposed()) {
      if (model.getLinesContent().join("\n") !== lines.join("\n")) {
        replace(0, model.getValueLength(), lines.join(eol))
      }
      model.pushStackElement()
    }
    onDone()
    resolve()
  }

  const tick = () => {
    if (model.isDisposed()) return finish()
    const now = performance.now()
    const passed = (now - last) * rate
    last = now
    const step = steps[index]
    if (!step) return finish()
    const start = starts[index] + offset
    if (pause > 0) {
      pause -= passed
      return point(start + normal(step.removed).length, true)
    }
    let budget = Math.max(1, Math.round(passed * speed))
    const removed = normal(step.removed)
    const text = normal(step.text)
    if (removedOf < removed.length) {
      const share = Math.max(1, removed.length / 40)
      const until = Math.min(
        removed.length,
        Math.ceil(removedOf + budget * share)
      )
      replace(
        start + removed.length - until,
        start + removed.length - removedOf,
        ""
      )
      removedOf = until
      return point(start + removed.length - until, false)
    }
    if (typedOf < text.length) {
      if (text[typedOf + budget - 1] === "\r") budget += 1
      if (/[\uD800-\uDBFF]/.test(text[typedOf + budget - 1] ?? "")) budget += 1
      const part = text.slice(typedOf, typedOf + budget)
      replace(start + typedOf, start + typedOf, part)
      typedOf += part.length
      point(start + typedOf, false)
      if (typedOf < text.length) return
    }
    offset += text.length - removed.length
    index += 1
    removedOf = 0
    typedOf = 0
    pause = MOVE_TIME
  }

  model.pushStackElement()
  const timer = setInterval(tick, TICK)
  return {
    done,
    finish,
    hurry() {
      rate = HURRY
    },
  }
}
