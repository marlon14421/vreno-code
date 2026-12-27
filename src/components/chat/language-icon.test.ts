/**
 * Tests for choosing language icons.
 */

import { describe, expect, it } from "vitest"

import { iconForFile, iconForLanguage } from "@/components/chat/language-icon"

describe("language icons", () => {
  it.each([
    ["session.ts", "typescript"],
    ["Login.tsx", "react_ts"],
    ["guard.rs", "rust"],
    ["check.py", "python"],
    ["login.css", "css"],
    ["package.json", "nodejs"],
    ["unknown.zzz", "file"],
    ["constructor", "file"],
  ])("%s uses %s", (file, icon) => {
    expect(iconForFile(file)).toBe(icon)
  })

  it("understands code block names", () => {
    expect(iconForLanguage("bash")).toBe("console")
    expect(iconForLanguage("TS")).toBe("typescript")
  })
})
