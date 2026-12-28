/**
 * Tests for the order of the chats in the sidebar.
 */

import { describe, expect, it } from "vitest"

import { foldersOf, groupChats } from "@/lib/history"
import type { Chat } from "@/lib/types"

const NOW = new Date(2026, 5, 15, 12).getTime()
const HOUR = 3_600_000

function chat(id: string, hoursAgo: number, folder = "/work/app") {
  return { id, cwd: folder, updatedAt: NOW - hoursAgo * HOUR } as Chat
}

function labels(chats: Chat[], active: string[] = [], limit = 50) {
  return groupChats(chats, new Set(active), limit, NOW).groups.map(
    ({ label, chats }) => [label, ...chats.map(({ id }) => id)]
  )
}

describe("groupChats", () => {
  it("sorts by day with the newest first", () => {
    const chats = [
      chat("old", 24 * 30),
      chat("yesterday", 13),
      chat("today", 11),
      chat("now", 0),
      chat("week", 24 * 4),
    ]
    expect(labels(chats)).toEqual([
      ["Today", "now", "today"],
      ["Yesterday", "yesterday"],
      ["Last 7 days", "week"],
      ["Older", "old"],
    ])
  })

  it("puts active chats first and only there", () => {
    expect(labels([chat("a", 1), chat("b", 90)], ["b"])).toEqual([
      ["Active", "b"],
      ["Today", "a"],
    ])
  })

  it("never hides active chats behind the limit", () => {
    const chats = [chat("a", 1), chat("b", 2), chat("c", 90)]
    const { groups, hidden } = groupChats(chats, new Set(["c"]), 1, NOW)
    expect(groups.map(({ label }) => label)).toEqual(["Active", "Today"])
    expect(hidden).toBe(1)
  })
})

describe("foldersOf", () => {
  it("adds folders of chats once, after the projects", () => {
    const chats = [
      chat("a", 1, "/work/app/"),
      chat("b", 1, "/x"),
      chat("c", 1, "/x"),
    ]
    expect(foldersOf(["/work/app"], chats)).toEqual(["/work/app", "/x"])
  })
})
