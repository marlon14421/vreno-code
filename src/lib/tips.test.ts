/**
 * Tests for the tips of the interface.
 */

import { describe, expect, it } from "vitest"

import { placeTip, readTip } from "@/lib/tips"

it("uses the first of several lines as heading", () => {
  expect(readTip("Refresh")).toEqual({ heading: null, text: "Refresh" })
  expect(readTip("Fallback\nSwitches\nmodels")).toEqual({
    heading: "Fallback",
    text: "Switches models",
  })
  expect(readTip("  ")).toBeNull()
})

describe("placeTip", () => {
  const view = { width: 800, height: 600 }
  const tip = { width: 200, height: 40 }

  it("sits above the middle of its target", () => {
    const target = { left: 300, top: 300, width: 100, height: 20 }
    expect(placeTip(target, tip, view)).toEqual({
      left: 250,
      top: 252,
      side: "top",
      arrow: 100,
    })
  })

  it("moves below at the top and stays inside the window", () => {
    const target = { left: 780, top: 5, width: 20, height: 20 }
    const place = placeTip(target, tip, view)
    expect(place).toMatchObject({ left: 592, top: 33, side: "bottom" })
    expect(place.arrow).toBe(186)
  })
})
