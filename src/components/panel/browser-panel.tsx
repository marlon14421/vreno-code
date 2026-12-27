/**
 * Web browser for previews and documentation. The page is a native webview placed exactly
 * over the empty area of this panel, so it is hidden while a popup needs that space.
 */

import { useEffect, useRef, useState } from "react"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ExternalLinkIcon,
  GlobeIcon,
  RefreshCwIcon,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { toAddress } from "@/lib/address"
import { backend } from "@/lib/api"
import { useApp } from "@/lib/store"
import type { Bounds } from "@/lib/types"

const POPUPS =
  "[data-slot$=overlay], [data-slot=toast], [role=menu], [role=listbox], [data-slot=popover-content]"

let lastUrl: string | null = null

function boundsOf(element: HTMLElement): Bounds {
  const { x, y, width, height } = element.getBoundingClientRect()
  return { x, y, width, height }
}

function isCovered({ x, y, width, height }: Bounds) {
  return [...document.querySelectorAll(POPUPS)].some((popup) => {
    const box = popup.getBoundingClientRect()
    return (
      box.width > 0 &&
      box.right > x &&
      box.left < x + width &&
      box.bottom > y &&
      box.top < y + height
    )
  })
}

export function BrowserPanel() {
  const area = useRef<HTMLDivElement>(null)
  const startPage = useApp((state) => state.settings.startPage)
  const [url, setUrl] = useState(lastUrl)
  const [address, setAddress] = useState(lastUrl ?? "")
  const [loading, setLoading] = useState(false)
  const active = url !== null

  useEffect(() => {
    let disposed = false
    let stop = () => {}
    void backend.browser
      .onPage((page) => {
        lastUrl = page.url
        setUrl(page.url)
        setAddress(page.url)
        setLoading(page.loading)
      })
      .then((unlisten) => {
        if (disposed) unlisten()
        else stop = unlisten
      })
    return () => {
      disposed = true
      stop()
    }
  }, [])

  useEffect(() => {
    const element = area.current
    if (!element || !active) return
    let frame = 0
    let placed = ""
    let shown: boolean | null = null
    const sync = () => {
      const bounds = boundsOf(element)
      const key = JSON.stringify(bounds)
      if (key !== placed && bounds.width > 0) {
        placed = key
        void backend.browser.place(bounds)
      }
      const visible = bounds.width > 0 && !isCovered(bounds)
      if (visible !== shown) {
        shown = visible
        void backend.browser.setVisible(visible)
      }
      frame = requestAnimationFrame(sync)
    }
    sync()
    return () => {
      cancelAnimationFrame(frame)
      void backend.browser.setVisible(false)
    }
  }, [active])

  const go = async (input: string) => {
    const next = toAddress(input)
    if (!next || !area.current) return
    setAddress(next)
    setLoading(true)
    try {
      await backend.browser.open(next, boundsOf(area.current))
      lastUrl = next
      setUrl(next)
    } catch (error) {
      setLoading(false)
      toast.add({
        type: "error",
        title: "The page could not be opened",
        description: String(error),
      })
    }
  }

  return (
    <div className="flex h-full flex-col">
      <form
        className="flex h-10 shrink-0 items-center gap-1 px-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          void go(address)
        }}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Back"
          disabled={!active}
          onClick={() => void backend.browser.act("back")}
        >
          <ChevronLeftIcon />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Forward"
          disabled={!active}
          onClick={() => void backend.browser.act("forward")}
        >
          <ChevronRightIcon />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Reload"
          disabled={!active}
          onClick={() => void backend.browser.act("reload")}
        >
          {loading ? <Spinner /> : <RefreshCwIcon />}
        </Button>
        <Input
          value={address}
          aria-label="Address"
          placeholder="Enter an address"
          spellCheck={false}
          className="h-7 text-xs md:text-xs"
          onFocus={(event) => event.target.select()}
          onChange={(event) => setAddress(event.target.value)}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Open in system browser"
          disabled={!active}
          onClick={() => url && void backend.openUrl(url)}
        >
          <ExternalLinkIcon />
        </Button>
      </form>
      <div ref={area} className="mx-1.5 mt-1 mb-2 min-h-0 flex-1">
        {!active && (
          <Empty className="h-full">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <GlobeIcon />
              </EmptyMedia>
              <EmptyTitle>Preview your app</EmptyTitle>
              <EmptyDescription>
                Enter an address above, or open your start page.
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => void go(startPage)}>
                Open {startPage.replace(/^https?:\/\//, "")}
              </Button>
            </EmptyContent>
          </Empty>
        )}
      </div>
    </div>
  )
}
