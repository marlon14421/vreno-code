/**
 * Tests for the address bar.
 */

import { expect, it } from "vitest"

import { toAddress } from "@/lib/address"

it.each([
  ["", null],
  ["https://a.dev/x", "https://a.dev/x"],
  ["localhost:3000", "http://localhost:3000"],
  ["192.168.0.2:80", "http://192.168.0.2:80"],
  ["ui.shadcn.com/docs", "https://ui.shadcn.com/docs"],
  ["react hooks", "https://duckduckgo.com/?q=react%20hooks"],
  ["javascript:alert(1)", "https://duckduckgo.com/?q=javascript%3Aalert(1)"],
])("%s becomes %s", (input, address) => {
  expect(toAddress(input)).toBe(address)
})
