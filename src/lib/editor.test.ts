/**
 * Tests for the paths of the code mode.
 */

import { expect, it } from "vitest"

import { fullPath, joinPath, parentOf } from "@/lib/editor"

it("builds paths for every system", () => {
  expect(joinPath("C:\\app", "a.ts")).toBe("C:\\app\\a.ts")
  expect(joinPath("ssh://me@box/srv", "a.ts")).toBe("ssh://me@box/srv/a.ts")
  expect(fullPath("C:\\app", "src/a.ts")).toBe("C:\\app\\src\\a.ts")
  expect(fullPath("/app", "src/a.ts")).toBe("/app/src/a.ts")
  expect(parentOf("C:\\app\\src\\a.ts")).toBe("C:\\app\\src")
  expect(parentOf("/app/a.ts")).toBe("/app")
})
