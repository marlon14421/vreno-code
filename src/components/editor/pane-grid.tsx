/**
 * The editor area with one or more panes. Panes lie flat next to each other and only change
 * their position, so an editor keeps running while the area is split.
 */

import { useRef } from "react"

import { CodeEditor } from "@/components/editor/code-editor"
import { DiffEditor } from "@/components/editor/diff-editor"
import { EditorTabs } from "@/components/editor/editor-tabs"
import { DragLayer } from "@/components/editor/tab-drag"
import { layoutOf, setLayout, useEditor } from "@/lib/editor"
import { type Area, type Divider, placesOf, resizeSplit } from "@/lib/split"
import type { FileLayout } from "@/lib/types"
import { cn } from "@/lib/utils"

const GAP = 8
const STEP = 0.04

function styleOf({ x, y, width, height }: Area): React.CSSProperties {
  const before = (start: number) => (start > 0.001 ? GAP / 2 : 0)
  const after = (end: number) => (end < 0.999 ? GAP / 2 : 0)
  return {
    left: `calc(${x * 100}% + ${before(x)}px)`,
    top: `calc(${y * 100}% + ${before(y)}px)`,
    right: `calc(${(1 - x - width) * 100}% + ${after(x + width)}px)`,
    bottom: `calc(${(1 - y - height) * 100}% + ${after(y + height)}px)`,
  }
}

export function PaneGrid({
  root,
  layout,
  empty,
}: {
  root: string
  layout: FileLayout
  empty: React.ReactNode
}) {
  const diff = useEditor((state) => state.diff)
  const area = useRef<HTMLDivElement>(null)
  const { panes, dividers } = placesOf(layout.root)
  const isAlone = panes.length === 1

  const focus = (id: string) => {
    const current = layoutOf(root)
    if (current.focus !== id) setLayout(root, { ...current, focus: id })
  }

  return (
    <div ref={area} className="relative min-h-0 flex-1">
      {panes
        .toSorted((a, b) => (a.pane.id < b.pane.id ? -1 : 1))
        .map(({ pane, area: place }) => {
          const { id, paths, active } = pane
          const isFocused = id === layout.focus
          return (
            <div
              key={id}
              data-pane={id}
              style={styleOf(place)}
              className="absolute"
              onPointerDownCapture={() => focus(id)}
              onFocusCapture={() => focus(id)}
            >
              <div
                data-slot={isAlone ? undefined : "surface"}
                className="flex h-full min-w-0 flex-col"
              >
                {paths.length > 0 && (
                  <EditorTabs
                    root={root}
                    pane={pane}
                    isFocused={isFocused || isAlone}
                  />
                )}
                {!active ? (
                  empty
                ) : diff === active ? (
                  <DiffEditor key={active} root={root} path={active} />
                ) : (
                  <CodeEditor root={root} path={active} isFocused={isFocused} />
                )}
              </div>
            </div>
          )
        })}
      {dividers.map((divider) => (
        <PaneDivider
          key={`${divider.split.id}-${divider.index}`}
          root={root}
          divider={divider}
          grid={area}
        />
      ))}
      <DragLayer />
    </div>
  )
}

function PaneDivider({
  root,
  divider: { split, index, area, length },
  grid,
}: {
  root: string
  divider: Divider
  grid: React.RefObject<HTMLDivElement | null>
}) {
  const start = useRef<{ position: number; share: number; full: number }>(null)
  const isRow = split.direction === "row"
  const share = split.sizes[index]
  const resize = (next: number) =>
    setLayout(root, resizeSplit(layoutOf(root), split.id, index, next))
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label="Resize editors"
      aria-orientation={isRow ? "vertical" : "horizontal"}
      aria-valuenow={Math.round(share * 100)}
      style={{
        left: `calc(${area.x * 100}% - ${isRow ? GAP / 2 : 0}px)`,
        top: `calc(${area.y * 100}% - ${isRow ? 0 : GAP / 2}px)`,
        width: isRow ? GAP : `${area.width * 100}%`,
        height: isRow ? `${area.height * 100}%` : GAP,
      }}
      className={cn(
        "absolute z-20 rounded-full outline-none hover:bg-ring/30 focus-visible:bg-ring/50",
        isRow ? "cursor-col-resize" : "cursor-row-resize"
      )}
      onPointerDown={(event) => {
        const box = grid.current?.getBoundingClientRect()
        if (!box) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = {
          position: isRow ? event.clientX : event.clientY,
          share,
          full: length * (isRow ? box.width : box.height),
        }
      }}
      onPointerMove={(event) => {
        if (!start.current) return
        const { position, share: before, full } = start.current
        const now = isRow ? event.clientX : event.clientY
        resize(before + (now - position) / full)
      }}
      onLostPointerCapture={() => {
        start.current = null
      }}
      onKeyDown={(event) => {
        const step = {
          ArrowLeft: isRow ? -STEP : 0,
          ArrowRight: isRow ? STEP : 0,
          ArrowUp: isRow ? 0 : -STEP,
          ArrowDown: isRow ? 0 : STEP,
        }[event.key]
        if (step) resize(share + step)
      }}
    />
  )
}
