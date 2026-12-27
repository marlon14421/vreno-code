/**
 * Small helpers for paths, numbers, times and labels.
 */

import type { Limit, PermissionMode } from "@/lib/types"

export const MODES: Record<
  PermissionMode,
  { label: string; description: string }
> = {
  ask: {
    label: "Ask before writing",
    description: "Approve every edit and command",
  },
  edits: {
    label: "Accept edits",
    description: "Edit files freely, ask for risky commands",
  },
  plan: { label: "Plan only", description: "Read and plan, change nothing" },
  full: { label: "Full access", description: "Never ask. Use with care" },
}

export function baseName(path: string) {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
}

export function isRemote(path: string | null | undefined) {
  return path?.startsWith("ssh://") ?? false
}

export function hostOf(path: string) {
  return /^ssh:\/\/([^/]+)/.exec(path)?.[1] ?? null
}

export function addressOf(host: string, path: string) {
  return `ssh://${host}${path}`
}

export function samePath(a: string, b: string) {
  const plain = (path: string) => path.replaceAll("\\", "/").replace(/\/+$/, "")
  const [first, second] = [plain(a), plain(b)]
  const isWindows = /^[a-z]:/i.test(first)
  return isWindows
    ? first.toLowerCase() === second.toLowerCase()
    : first === second
}

export function relativePath(path: string, root: string) {
  const file = path.replace(/^ssh:\/\/[^/]+/, "").replaceAll("\\", "/")
  const base =
    root
      .replace(/^ssh:\/\/[^/]+/, "")
      .replaceAll("\\", "/")
      .replace(/\/$/, "") + "/"
  return file.toLowerCase().startsWith(base.toLowerCase())
    ? file.slice(base.length)
    : file
}

export function splitPath(path: string): [string, string] {
  const index = path.lastIndexOf("/") + 1
  return [path.slice(0, index), path.slice(index)]
}

export function tokens(value: number) {
  if (value >= 1_000_000) return `${+(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${Math.round(value / 1_000)}k`
  return String(value)
}

export function duration(ms: number) {
  const seconds = Math.max(1, Math.round(ms / 1000))
  if (seconds < 60) return `${seconds} s`
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`
}

export function age(timestamp: number) {
  const minutes = Math.floor((Date.now() - timestamp) / 60_000)
  if (minutes < 1) return "now"
  if (minutes < 60) return `${minutes}m`
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / 1440)}d`
}

export function resetTime({ resetsAt }: Limit) {
  if (resetsAt === null) return null
  const date = new Date(
    typeof resetsAt === "number" ? resetsAt * 1000 : resetsAt
  )
  if (Number.isNaN(date.getTime())) return null
  const today = date.toDateString() === new Date().toDateString()
  return date.toLocaleString("en", {
    weekday: today ? undefined : "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}

export function effortLabel(effort: string) {
  if (effort === "xhigh") return "Extra high"
  return effort.charAt(0).toUpperCase() + effort.slice(1)
}
