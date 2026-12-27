/**
 * Tests for the split editor area.
 */

import { describe, expect, it } from "vitest"

import {
  allPaths,
  changePanes,
  closeTab,
  focusedPane,
  isSplit,
  moveTab,
  NO_LAYOUT,
  openTab,
  panesOf,
  placesOf,
  renamePaths,
  resizeSplit,
  splitPane,
  toLayout,
  zoneAt,
} from "@/lib/split"
import type { FileLayout } from "@/lib/types"

const start = toLayout({ paths: ["/a", "/b", "/c"], active: "/b" })
const right = splitPane(start, "/b", "main", "main", "right", "r")

function shape({ root }: FileLayout) {
  return panesOf(root).map(({ paths, active }) => `${paths.join()}>${active}`)
}

describe("tabs", () => {
  it("shows the neighbor after closing the active file", () => {
    expect(shape(closeTab(start, "/b"))).toEqual(["/a,/c>/c"])
    expect(shape(closeTab(start, "/a"))).toEqual(["/b,/c>/b"])
    const last = closeTab(closeTab(closeTab(start, "/a"), "/b"), "/c")
    expect(last).toEqual(NO_LAYOUT)
  })

  it("changes the order inside a pane", () => {
    expect(shape(moveTab(start, "/a", "main", "main", 3))).toEqual([
      "/b,/c,/a>/a",
    ])
    expect(shape(moveTab(start, "/c", "main", "main", 0))).toEqual([
      "/c,/a,/b>/c",
    ])
    expect(shape(moveTab(start, "/b", "main", "main"))).toEqual(["/a,/b,/c>/b"])
  })

  it("follows renamed files and folders", () => {
    const open = toLayout({ paths: ["/x/src/a", "/x/src2/b"], active: null })
    expect(allPaths(renamePaths(open, "/x/src", "/x/lib"))).toEqual([
      "/x/lib/a",
      "/x/src2/b",
    ])
  })
})

describe("splits", () => {
  it("moves a tab to every edge and focuses it", () => {
    expect(shape(right)).toEqual(["/a,/c>/c", "/b>/b"])
    expect(focusedPane(right).id).toBe("r")
    expect(shape(splitPane(start, "/b", "main", "main", "top", "t"))).toEqual([
      "/b>/b",
      "/a,/c>/c",
    ])
  })

  it("shows a file twice when it is the only one", () => {
    const one = toLayout({ paths: ["/a"], active: "/a" })
    expect(shape(splitPane(one, "/a", "main", "main", "right", "r"))).toEqual([
      "/a>/a",
      "/a>/a",
    ])
  })

  it("nests different directions and joins equal ones", () => {
    const down = splitPane(right, "/a", "main", "r", "bottom", "d")
    expect(isSplit(down.root) && down.root.children.length).toBe(2)
    const wide = splitPane(right, "/a", "main", "r", "right", "w")
    expect(isSplit(wide.root) && wide.root.sizes).toEqual([0.5, 0.25, 0.25])
  })

  it("removes empty panes and gives their space back", () => {
    expect(shape(closeTab(right, "/b", "r"))).toEqual(["/a,/c>/c"])
    expect(isSplit(moveTab(right, "/b", "r", "main").root)).toBe(false)
    const wide = splitPane(right, "/a", "main", "r", "right", "w")
    const less = closeTab(wide, "/b")
    const sizes = isSplit(less.root) ? less.root.sizes : []
    expect(sizes[0] + sizes[1]).toBeCloseTo(1)
  })

  it("opens a file where it already is, otherwise in the focused pane", () => {
    expect(openTab(right, "/a").focus).toBe("main")
    expect(shape(openTab(right, "/new"))).toEqual(["/a,/c>/c", "/b,/new>/new"])
  })

  it("changes every pane at once", () => {
    const next = changePanes(right, ({ active }) => ({
      paths: active ? [active] : [],
      active,
    }))
    expect(shape(next)).toEqual(["/c>/c", "/b>/b"])
  })

  it("resizes two neighbors within limits", () => {
    const id = isSplit(right.root) ? right.root.id : ""
    const sizes = (share: number) => {
      const { root } = resizeSplit(right, id, 0, share)
      return isSplit(root) ? root.sizes : []
    }
    expect(sizes(0.7)[0]).toBeCloseTo(0.7)
    expect(sizes(2)[0]).toBeCloseTo(0.9)
  })
})

it("places panes and dividers", () => {
  const down = splitPane(right, "/a", "main", "r", "bottom", "d")
  const { panes, dividers } = placesOf(down.root)
  expect(panes.map(({ area }) => area)).toEqual([
    { x: 0, y: 0, width: 0.5, height: 1 },
    { x: 0.5, y: 0, width: 0.5, height: 0.5 },
    { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
  ])
  expect(dividers).toHaveLength(2)
})

it("finds the edge under the pointer", () => {
  const area = { x: 100, y: 0, width: 400, height: 400 }
  expect(zoneAt(area, 120, 200)).toBe("left")
  expect(zoneAt(area, 480, 200)).toBe("right")
  expect(zoneAt(area, 300, 20)).toBe("top")
  expect(zoneAt(area, 300, 380)).toBe("bottom")
  expect(zoneAt(area, 300, 200)).toBe("center")
})
