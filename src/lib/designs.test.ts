/**
 * Checks that every design is complete and readable in light and dark mode.
 */

import { describe, expect, it } from "vitest"

import source from "@/designs.css?raw"
import { DESIGNS, toDesign } from "@/lib/designs"

const css = source.replaceAll("\r\n", "\n")

function colorsOf(selector: string) {
  const block = css.split(`\n${selector} {\n`)[1]?.split("}")[0] ?? ""
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+): oklch\(([\d. ]+)/g)].map(
      ([, name, values]) => [name, values.trim().split(" ").map(Number)]
    )
  )
}

function luminance([l, c, h]: number[]) {
  const angle = (h * Math.PI) / 180
  const [a, b] = [c * Math.cos(angle), c * Math.sin(angle)]
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const [red, green, blue] = [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ].map((value) => Math.min(1, Math.max(0, value)))
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

function contrast(first: number[], second: number[]) {
  const [dark, light] = [luminance(first), luminance(second)].sort(
    (a, b) => a - b
  )
  return (light + 0.05) / (dark + 0.05)
}

describe.each(DESIGNS)("$name", ({ id }) => {
  it.each([
    ["light", `[data-design="${id}"]`],
    ["dark", `.dark [data-design="${id}"]`],
  ])("is readable in %s mode", (_, selector) => {
    const colors = colorsOf(selector)
    expect(Object.keys(colors)).toHaveLength(10)
    for (const surface of ["canvas", "side", "raised", "soft"]) {
      expect(contrast(colors.ink, colors[surface])).toBeGreaterThan(7)
      expect(contrast(colors.quiet, colors[surface])).toBeGreaterThan(4.5)
      expect(contrast(colors.brand, colors[surface])).toBeGreaterThan(3)
    }
    expect(contrast(colors["on-brand"], colors.brand)).toBeGreaterThan(4.5)
  })
})

it("falls back to the standard design", () => {
  expect(toDesign("winter")).toBe("winter")
  expect(toDesign("unknown")).toBe("standard")
  expect(toDesign(null)).toBe("standard")
})
