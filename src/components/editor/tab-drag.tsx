/**
 * Dragging files in the code mode. A tab, or a file of the explorer, can be dropped between
 * other tabs, into a pane or onto one of its edges, which splits the pane.
 */

import { useEffect } from "react"
import { createPortal } from "react-dom"
import { create } from "zustand"

import { iconForFile, LanguageIcon } from "@/components/chat/language-icon"
import { layoutOf, setLayout, useEditor } from "@/lib/editor"
import { baseName } from "@/lib/format"
import { moveTab, splitPane, type Zone, zoneAt } from "@/lib/split"

const START = 6
const MIN_WIDTH = 320
const MIN_HEIGHT = 200

interface Box {
  left: number
  top: number
  width: number
  height: number
}

type Target =
  | { kind: "zone"; pane: string; zone: Zone; box: Box }
  | { kind: "tab"; pane: string; index: number; box: Box }

interface Drag {
  path: string
  from: string | null
  x: number
  y: number
  target: Target | null
}

const useDrag = create<{ drag: Drag | null }>(() => ({ drag: null }))

let droppedAt = 0

export function wasDragged() {
  return Date.now() - droppedAt < 100
}

function contains({ left, top, width, height }: Box, x: number, y: number) {
  return x >= left && x < left + width && y >= top && y < top + height
}

function half({ left, top, width, height }: Box, zone: Zone): Box {
  switch (zone) {
    case "left":
      return { left, top, width: width / 2, height }
    case "right":
      return { left: left + width / 2, top, width: width / 2, height }
    case "top":
      return { left, top, width, height: height / 2 }
    case "bottom":
      return { left, top: top + height / 2, width, height: height / 2 }
    case "center":
      return { left, top, width, height }
  }
}

function targetAt(x: number, y: number): Target | null {
  const element = [
    ...document.querySelectorAll<HTMLElement>("[data-pane]"),
  ].find((pane) => contains(pane.getBoundingClientRect(), x, y))
  const pane = element?.dataset.pane
  if (!element || !pane) return null
  const box = element.getBoundingClientRect()
  const strip = element.querySelector("[role=tablist]")?.getBoundingClientRect()
  if (strip && contains(strip, x, y)) {
    const tabs = [...element.querySelectorAll("[data-tab]")].map((tab) =>
      tab.getBoundingClientRect()
    )
    const found = tabs.findIndex(({ left, width }) => x < left + width / 2)
    const index = found === -1 ? tabs.length : found
    const next = tabs[index]
    const left = next ? next.left - 2 : (tabs.at(-1)?.right ?? strip.left)
    return {
      kind: "tab",
      pane,
      index,
      box: { left, top: strip.top + 10, width: 2, height: strip.height - 20 },
    }
  }
  const top = strip?.bottom ?? box.top
  const body = {
    left: box.left,
    top,
    width: box.width,
    height: box.bottom - top,
  }
  const zone = zoneAt({ ...body, x: body.left, y: body.top }, x, y)
  const isSideways = zone === "left" || zone === "right"
  const fits =
    zone === "center" ||
    (isSideways ? box.width >= MIN_WIDTH : box.height >= MIN_HEIGHT)
  const used = fits ? zone : "center"
  return { kind: "zone", pane, zone: used, box: half(body, used) }
}

function drop(root: string, { path, from, target }: Drag) {
  if (!target) return
  const layout = layoutOf(root)
  useEditor.setState({ quietPath: null })
  if (target.kind === "tab") {
    setLayout(root, moveTab(layout, path, from, target.pane, target.index))
  } else if (target.zone === "center") {
    setLayout(root, moveTab(layout, path, from, target.pane))
  } else {
    const id = crypto.randomUUID()
    setLayout(root, splitPane(layout, path, from, target.pane, target.zone, id))
  }
}

export function startDrag(
  event: React.PointerEvent<HTMLElement>,
  root: string,
  path: string,
  from: string | null
) {
  if (event.button !== 0 || event.pointerType === "touch") return
  const start = { x: event.clientX, y: event.clientY }
  const element = event.currentTarget
  const { pointerId } = event

  const onMove = ({ clientX: x, clientY: y }: PointerEvent) => {
    const { drag } = useDrag.getState()
    if (!drag) {
      if (Math.hypot(x - start.x, y - start.y) < START) return
      element.setPointerCapture(pointerId)
    }
    useDrag.setState({ drag: { path, from, x, y, target: targetAt(x, y) } })
  }
  const stop = () => {
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", onUp)
    window.removeEventListener("pointercancel", stop)
    window.removeEventListener("blur", stop)
    window.removeEventListener("keydown", onKey, true)
    if (useDrag.getState().drag) droppedAt = Date.now()
    useDrag.setState({ drag: null })
  }
  const onUp = () => {
    const { drag } = useDrag.getState()
    stop()
    if (drag) drop(root, drag)
  }
  const onKey = (key: KeyboardEvent) => {
    if (key.key !== "Escape" || !useDrag.getState().drag) return
    key.stopPropagation()
    stop()
  }
  window.addEventListener("pointermove", onMove)
  window.addEventListener("pointerup", onUp)
  window.addEventListener("pointercancel", stop)
  window.addEventListener("blur", stop)
  window.addEventListener("keydown", onKey, true)
}

export function DragLayer() {
  const drag = useDrag((state) => state.drag)
  const isDragging = drag !== null

  useEffect(() => {
    if (!isDragging) return
    document.body.classList.add("is-dragging")
    return () => document.body.classList.remove("is-dragging")
  }, [isDragging])

  if (!drag) return null
  const { path, x, y, target } = drag
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[90]">
      {target && (
        <div
          data-drop={target.kind === "tab" ? "tab" : target.zone}
          className="drop-area"
          style={target.box}
        />
      )}
      <div
        style={{ left: x + 12, top: y + 8 }}
        className="fixed flex h-8 items-center gap-1.5 rounded-lg border bg-popover px-3 text-sm text-popover-foreground shadow-lg"
      >
        <LanguageIcon icon={iconForFile(baseName(path))} />
        {baseName(path)}
      </div>
    </div>,
    document.body
  )
}
