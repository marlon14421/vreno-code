/**
 * Tips of the interface. They replace the plain tooltips of the system: every element with a
 * `title`, and every icon button with an `aria-label`, gets one. The first line of a title
 * with several lines is the heading, `aria-keyshortcuts` is shown as keys.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { Kbd } from "@/components/ui/kbd"
import { isMac } from "@/lib/platform"
import { placeTip, readTip } from "@/lib/tips"
import { cn } from "@/lib/utils"

const DELAY = 450
const NEXT_DELAY = 80
const WARM_TIME = 400
const TARGET = "[title], button[aria-label], [role=tab][aria-label]"
const FOREIGN = ".monaco-editor, .xterm"

interface Tip {
  target: HTMLElement
  heading: string | null
  text: string
  keys: string[]
}

function isCut(element: HTMLElement) {
  return [element, ...element.querySelectorAll<HTMLElement>("*")].some(
    ({ scrollWidth, clientWidth }) =>
      clientWidth > 0 && scrollWidth > clientWidth + 1
  )
}

function tipOf(target: HTMLElement, title: string | null): Tip | null {
  const visible = target.textContent?.trim() ?? ""
  const label = visible ? null : target.getAttribute("aria-label")
  const found = readTip(title ?? label ?? "")
  if (!found) return null
  if (!found.heading && found.text === visible && !isCut(target)) return null
  const keys = target.getAttribute("aria-keyshortcuts")?.split("+") ?? []
  return {
    ...found,
    target,
    keys: keys.map((key) => (key === "Control" ? (isMac ? "⌘" : "Ctrl") : key)),
  }
}

export function Tips() {
  const [tip, setTip] = useState<Tip | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let target: HTMLElement | null = null
    let title: string | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let hiddenAt = 0
    let isShown = false
    let tabbedAt = 0

    const hide = () => {
      clearTimeout(timer)
      if (isShown) hiddenAt = Date.now()
      isShown = false
      setTip(null)
    }
    const takeTitle = () => {
      const found = target?.getAttribute("title")
      if (!target || !found) return false
      title = found
      target.removeAttribute("title")
      return true
    }
    const changes = new MutationObserver(() => {
      if (takeTitle() && isShown && target) setTip(tipOf(target, title))
    })
    const leave = () => {
      changes.disconnect()
      if (target && title !== null && !target.hasAttribute("title")) {
        target.setAttribute("title", title)
      }
      target = null
      title = null
      hide()
    }
    const enter = (element: EventTarget | null) => {
      const next =
        element instanceof Element && !element.closest(FOREIGN)
          ? target?.contains(element) && !innerTarget(element, target)
            ? target
            : element.closest<HTMLElement>(TARGET)
          : null
      if (next === target) return
      leave()
      if (!next) return
      target = next
      takeTitle()
      changes.observe(next, { attributeFilter: ["title"] })
      const isWarm = Date.now() - hiddenAt < WARM_TIME
      timer = setTimeout(
        () => {
          if (!next.isConnected || next.ariaExpanded === "true") return
          const found = tipOf(next, title)
          isShown = found !== null
          setTip(found)
        },
        isWarm ? NEXT_DELAY : DELAY
      )
    }
    const onOver = (event: PointerEvent) => {
      if (event.pointerType !== "touch") enter(event.target)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") tabbedAt = Date.now()
      hide()
    }
    const onFocus = (event: FocusEvent) => {
      if (Date.now() - tabbedAt < 200) enter(event.target)
    }
    const options = { capture: true }
    document.addEventListener("pointerover", onOver, options)
    document.documentElement.addEventListener("pointerleave", leave)
    document.addEventListener("pointerdown", hide, options)
    document.addEventListener("keydown", onKey, options)
    document.addEventListener("focusin", onFocus, options)
    document.addEventListener("scroll", hide, options)
    window.addEventListener("blur", leave)
    return () => {
      leave()
      document.removeEventListener("pointerover", onOver, options)
      document.documentElement.removeEventListener("pointerleave", leave)
      document.removeEventListener("pointerdown", hide, options)
      document.removeEventListener("keydown", onKey, options)
      document.removeEventListener("focusin", onFocus, options)
      document.removeEventListener("scroll", hide, options)
      window.removeEventListener("blur", leave)
    }
  }, [])

  useEffect(() => {
    if (!tip) return
    const timer = setInterval(() => {
      if (!tip.target.isConnected) setTip(null)
    }, 200)
    return () => clearInterval(timer)
  }, [tip])

  useLayoutEffect(() => {
    const element = box.current
    if (!tip || !element) return
    const { left, top, side, arrow } = placeTip(
      tip.target.getBoundingClientRect(),
      { width: element.offsetWidth, height: element.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight }
    )
    element.style.left = `${left}px`
    element.style.top = `${top}px`
    element.style.setProperty("--tip-arrow", `${arrow}px`)
    element.dataset.side = side
  }, [tip])

  if (!tip) return null
  const isRich = tip.heading !== null
  return createPortal(
    <div
      ref={box}
      role="tooltip"
      className={cn("tip", isRich && "tip-rich")}
      key={`${tip.heading}${tip.text}`}
    >
      {isRich && <strong className="font-medium">{tip.heading}</strong>}
      <span className="flex items-center gap-2">
        <span className={cn(isRich && "text-muted-foreground")}>
          {tip.text}
        </span>
        {tip.keys.length > 0 && (
          <span className="flex shrink-0 gap-1">
            {tip.keys.map((key) => (
              <Kbd key={key}>{key}</Kbd>
            ))}
          </span>
        )}
      </span>
    </div>,
    document.body
  )
}

function innerTarget(element: Element, target: HTMLElement) {
  const nearest = element.closest(TARGET)
  return nearest !== null && nearest !== target && target.contains(nearest)
}
