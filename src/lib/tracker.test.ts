/**
 * Tests for the AI tracker.
 */

import { describe, expect, it } from "vitest"

import {
  addedLines,
  linesBefore,
  newLines,
  onlyActive,
  projectPath,
  typingSteps,
  writtenSince,
} from "@/lib/tracker"

describe("projectPath", () => {
  it("finds files of the project on every system", () => {
    expect(projectPath("c:/app/src/a.ts", "C:\\app")).toBe("C:\\app\\src\\a.ts")
    expect(projectPath("./src/a.ts", "/app")).toBe("/app/src/a.ts")
    expect(projectPath("/srv/a.ts", "ssh://me@box/srv")).toBe(
      "ssh://me@box/srv/a.ts"
    )
  })

  it("ignores files outside the project", () => {
    expect(projectPath("C:\\app2\\a.ts", "C:\\app")).toBeNull()
    expect(projectPath("/other/a.ts", "/app")).toBeNull()
    expect(projectPath("../a.ts", "/app")).toBeNull()
    expect(projectPath("", "/app")).toBeNull()
  })
})

it("reads the added lines of a diff", () => {
  const diff = "--- a\n+++ b\n@@ -1,2 +1,3 @@\n a\n-b\n+c\n+d\n@@ -9 +10 @@\n+e"
  expect(addedLines(diff)).toEqual([
    { line: 2, text: "c" },
    { line: 3, text: "d" },
    { line: 10, text: "e" },
  ])
})

it("finds the new lines between two versions", () => {
  expect(newLines(["a", "b", "c", "d"], ["a", "x", "c", "y", "d"])).toEqual([
    2, 4,
  ])
  expect(newLines(["a"], ["a"])).toEqual([])
  expect(newLines(["a", "a"], ["a"])).toEqual([])
})

function typeInto(before: string[], after: string[]) {
  const lines = before.join("\n").split("\n")
  const offsetOf = (line: number, column: number) =>
    lines.slice(0, line).reduce((sum, { length }) => sum + length + 1, 0) +
    column
  let text = before.join("\n")
  let moved = 0
  for (const step of typingSteps(before, after)) {
    const at = offsetOf(step.line, step.column) + moved
    const end = at + step.removed.length
    expect(text.slice(at, end)).toBe(step.removed)
    text = text.slice(0, at) + step.text + text.slice(end)
    moved += step.text.length - step.removed.length
  }
  return text
}

it("types from every old text to the new one", () => {
  const texts = [
    "",
    "a",
    "a\n",
    "a\nb\nc",
    "b\nc\n",
    "x\na\nc\ny",
    "c\nb\na\n\n",
  ]
  for (const before of texts) {
    for (const after of texts) {
      expect(typeInto(before.split("\n"), after.split("\n"))).toBe(after)
    }
  }
})

it("types only the changed part of a line", () => {
  expect(typingSteps(["v = 120", "x"], ["v = 999", "x"])).toEqual([
    { line: 0, column: 4, removed: "120", text: "999" },
  ])
})

it("rebuilds the text before a change", () => {
  const diff = "@@ -1,2 +1,2 @@\n a\n-b\n+c\n@@ -9 +9,2 @@\n+z\n i"
  const after = ["a", "c", "3", "4", "5", "6", "7", "8", "z", "i"]
  expect(linesBefore(after, diff)?.join("")).toBe("ab345678i")
  expect(linesBefore(["other"], diff)).toBeNull()
  expect(linesBefore(["x", ""], "@@ -0,0 +1 @@\n+x")).toEqual([""])
})

it("finds files written since the last look", () => {
  const before = new Map([
    ["a", "1"],
    ["b", "1"],
  ])
  const after = new Map([
    ["a", "1"],
    ["b", "2"],
    ["c", "1"],
    ["gone", ""],
  ])
  expect(writtenSince(before, after)).toEqual(["b", "c"])
})

it("keeps one file open but never drops unsaved changes", () => {
  const files = { paths: ["a", "b", "c"], active: "c" }
  expect(onlyActive(files, () => false).paths).toEqual(["c"])
  expect(onlyActive(files, (path) => path === "a").paths).toEqual(["a", "c"])
})
