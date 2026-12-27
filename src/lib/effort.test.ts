/**
 * Tests for effort colors.
 */

import { expect, it } from "vitest"

import { effortColor, effortGradient } from "@/lib/effort"

it("gives every known level its own color", () => {
  const levels = ["low", "medium", "high", "xhigh", "max", "ultra"]
  const colors = new Set(levels.map((level) => effortColor(level)))
  expect(colors.size).toBe(levels.length)
})

it("colors unknown levels by their position", () => {
  expect(effortColor("tiny", 0)).not.toBe(effortColor("huge", 1))
})

it("builds a gradient from exactly the levels of the model", () => {
  expect(effortGradient(["low", "max"]).match(/oklch/g)).toHaveLength(2)
})
