/**
 * Order of the chats in the sidebar: chats that work or wait first, then by day.
 */

import { samePath } from "@/lib/format"
import type { Chat } from "@/lib/types"

export interface ChatGroup {
  label: string
  chats: Chat[]
}

const ACTIVE = "Active"

export function folderOf({ project, cwd }: Pick<Chat, "project" | "cwd">) {
  return project ?? cwd
}

/** All folders to choose from: the opened projects first, then folders only chats know. */
export function foldersOf(projects: string[], chats: Chat[]) {
  const folders = [...projects]
  for (const chat of chats) {
    const folder = folderOf(chat)
    if (!folders.some((known) => samePath(known, folder))) folders.push(folder)
  }
  return folders
}

function dayLabel(timestamp: number, now: number) {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const daysAgo = (days: number) =>
    new Date(start).setDate(start.getDate() - days)
  if (timestamp >= start.getTime()) return "Today"
  if (timestamp >= daysAgo(1)) return "Yesterday"
  if (timestamp >= daysAgo(7)) return "Last 7 days"
  return "Older"
}

/** Groups chats, newest first. Active chats always show, the others only up to the limit. */
export function groupChats(
  chats: Chat[],
  activeIds: ReadonlySet<string>,
  limit: number,
  now = Date.now()
) {
  const sorted = [...chats].sort((a, b) => b.updatedAt - a.updatedAt)
  const rest = sorted.filter(({ id }) => !activeIds.has(id))
  const groups: ChatGroup[] = []
  const active = sorted.filter(({ id }) => activeIds.has(id))
  if (active.length > 0) groups.push({ label: ACTIVE, chats: active })
  for (const chat of rest.slice(0, limit)) {
    const label = dayLabel(chat.updatedAt, now)
    const last = groups.at(-1)
    if (last?.label === label) last.chats.push(chat)
    else groups.push({ label, chats: [chat] })
  }
  return { groups, hidden: Math.max(0, rest.length - limit) }
}
