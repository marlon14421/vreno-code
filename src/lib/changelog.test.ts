/**
 * Tests for the news after an update.
 */

import { expect, it } from "vitest"

import { parseChangelog, shouldShowNews } from "@/lib/changelog"

import source from "../../CHANGELOG.md?raw"

it("reads versions, topics and items", () => {
  const text =
    "# Changelog\n\nIntro.\n\n## 2\n\n### A\n\n- one\n- two\n\n## 1\n"
  expect(parseChangelog(text)).toEqual([
    { version: "2", topics: [{ title: "A", items: ["one", "two"] }] },
    { version: "1", topics: [] },
  ])
})

it("has something to say about every version", () => {
  for (const { topics } of parseChangelog(source)) {
    expect(topics.length).toBeGreaterThan(0)
    for (const { items } of topics) expect(items.length).toBeGreaterThan(0)
  }
})

it("shows news once after an update and never on the first start", () => {
  expect(shouldShowNews("0.1.1", undefined, true)).toBe(false)
  expect(shouldShowNews("0.1.1", undefined, false)).toBe(true)
  expect(shouldShowNews("0.1.1", "0.1.0", false)).toBe(true)
  expect(shouldShowNews("0.1.1", "0.1.1", false)).toBe(false)
})
