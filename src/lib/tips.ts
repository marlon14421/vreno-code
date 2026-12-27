/**
 * Text and position of the tips that appear while the pointer rests on something.
 */

const GAP = 8
const EDGE = 8
const ARROW_EDGE = 14

interface Size {
  width: number
  height: number
}

interface Area extends Size {
  left: number
  top: number
}

export function readTip(title: string) {
  const [first, ...rest] = title.trim().split("\n")
  if (!first) return null
  const text = rest.join(" ").trim()
  return text ? { heading: first, text } : { heading: null, text: first }
}

export function placeTip(target: Area, tip: Size, view: Size) {
  const center = target.left + target.width / 2
  const most = Math.max(EDGE, view.width - tip.width - EDGE)
  const left = Math.min(most, Math.max(EDGE, center - tip.width / 2))
  const above = target.top - tip.height - GAP
  const below = target.top + target.height + GAP
  const isAbove = above >= EDGE
  const arrow = Math.min(
    tip.width - ARROW_EDGE,
    Math.max(ARROW_EDGE, center - left)
  )
  return {
    left,
    top: isAbove
      ? above
      : Math.max(EDGE, Math.min(below, view.height - tip.height - EDGE)),
    side: isAbove ? "top" : "bottom",
    arrow,
  }
}
