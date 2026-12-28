/**
 * Tests for the tabs of the terminal.
 */

import { expect, it } from "vitest"

import { addTab, endTab, NO_TABS, removeTab } from "@/lib/terminal-tabs"

const three = ["a", "b", "c"].reduce(addTab, NO_TABS)

it("selects a new tab and gives it the lowest free number", () => {
  expect(three.active).toBe("c")
  expect(three.tabs.map(({ number }) => number)).toEqual([1, 2, 3])
  const again = addTab(removeTab(three, "a"), "d")
  expect(again.tabs.map(({ number }) => number)).toEqual([2, 3, 1])
})

it("selects a neighbor when the selected tab closes", () => {
  expect(removeTab(three, "c").active).toBe("b")
  expect(removeTab({ ...three, active: "a" }, "a").active).toBe("b")
  expect(removeTab(three, "a").active).toBe("c")
  expect(removeTab(addTab(NO_TABS, "a"), "a")).toEqual(NO_TABS)
})

it("keeps a tab whose shell has ended", () => {
  expect(endTab(three, "b").tabs.map((tab) => tab.hasEnded)).toEqual([
    false,
    true,
    false,
  ])
})
