/**
 * Helpers of the AI tracker: which file of the project was written and which lines are new.
 */

import { fullPath } from "@/lib/editor"
import { relativePath } from "@/lib/format"
import type { OpenFiles } from "@/lib/types"

const MAX_COMPARED = 1_000_000

export interface AddedLine {
  line: number
  text: string
}

export function projectPath(path: string, root: string) {
  const relative = relativePath(path, root).replace(/^(\.\/)+/, "")
  const isOutside =
    /^([a-z]:|\/|[a-z]+:\/\/)/i.test(relative) ||
    relative.split("/").includes("..")
  return relative && !isOutside ? fullPath(root, relative) : null
}

export function addedLines(diff: string): AddedLine[] {
  const added: AddedLine[] = []
  let line = 0
  for (const row of diff.split(/\r?\n/)) {
    const start = /^@@ -\S+ \+(\d+)/.exec(row)?.[1]
    if (start) line = Number(start)
    else if (line === 0 || row.startsWith("-") || row.startsWith("\\")) continue
    else {
      if (row.startsWith("+")) added.push({ line, text: row.slice(1) })
      line += 1
    }
  }
  return added
}

interface Hunk {
  start: number
  removed: string[]
  added: string[]
}

export interface TypingStep {
  line: number
  column: number
  removed: string
  text: string
}

export function changedHunks(before: string[], after: string[]): Hunk[] {
  const last = Math.min(before.length, after.length)
  let start = 0
  while (start < last && before[start] === after[start]) start += 1
  let end = 0
  while (end < last - start && before.at(-1 - end) === after.at(-1 - end)) {
    end += 1
  }
  const old = before.slice(start, before.length - end)
  const next = after.slice(start, after.length - end)
  if (old.length === 0 && next.length === 0) return []
  if (old.length * next.length > MAX_COMPARED) {
    return [{ start, removed: old, added: next }]
  }
  const width = next.length + 1
  const same = new Uint32Array((old.length + 1) * width)
  for (let a = old.length - 1; a >= 0; a -= 1) {
    for (let b = next.length - 1; b >= 0; b -= 1) {
      same[a * width + b] =
        old[a] === next[b]
          ? same[(a + 1) * width + b + 1] + 1
          : Math.max(same[(a + 1) * width + b], same[a * width + b + 1])
    }
  }
  const hunks: Hunk[] = []
  let hunk: Hunk | null = null
  let [a, b] = [0, 0]
  while (a < old.length || b < next.length) {
    if (a < old.length && b < next.length && old[a] === next[b]) {
      hunk = null
      a += 1
      b += 1
      continue
    }
    if (!hunk) {
      hunk = { start: start + a, removed: [], added: [] }
      hunks.push(hunk)
    }
    const isAdded =
      a === old.length ||
      (b < next.length && same[a * width + b + 1] > same[(a + 1) * width + b])
    if (isAdded) hunk.added.push(next[b++])
    else hunk.removed.push(old[a++])
  }
  return hunks
}

export function newLines(before: string[], after: string[]) {
  let moved = 0
  return changedHunks(before, after).flatMap(({ start, removed, added }) => {
    const first = start + moved + 1
    moved += added.length - removed.length
    return added.map((_, index) => first + index)
  })
}

export function typingSteps(before: string[], after: string[]): TypingStep[] {
  return changedHunks(before, after).map(({ start, removed, added }) => {
    const isAtEnd = start + removed.length === before.length
    const isBreakBefore = isAtEnd && start > 0
    const join = (lines: string[]) =>
      lines
        .map((line) => (isBreakBefore ? `\n${line}` : line))
        .join(isBreakBefore ? "" : "\n") +
      (!isAtEnd && lines.length ? "\n" : "")
    const [old, next] = [join(removed), join(added)]
    const most = Math.min(old.length, next.length)
    let head = 0
    while (head < most && old[head] === next[head]) head += 1
    let tail = 0
    while (tail < most - head && old.at(-1 - tail) === next.at(-1 - tail)) {
      tail += 1
    }
    const text = next.slice(head, next.length - tail)
    const gone = old.slice(head, old.length - tail)
    return {
      line: isBreakBefore ? start - 1 : start,
      column: isBreakBefore ? before[start - 1].length + head : head,
      removed: gone,
      text,
    }
  })
}

export function linesBefore(after: string[], diff: string) {
  const before = [...after]
  const hunks: { start: number; old: string[]; next: string[] }[] = []
  for (const row of diff.split(/\r?\n/)) {
    const start = /^@@ -\S+ \+(\d+)/.exec(row)?.[1]
    const hunk = hunks.at(-1)
    if (start) {
      hunks.push({ start: Math.max(1, Number(start)), old: [], next: [] })
    } else if (hunk && /^[ +-]/.test(row)) {
      if (row[0] !== "+") hunk.old.push(row.slice(1))
      if (row[0] !== "-") hunk.next.push(row.slice(1))
    }
  }
  for (const { start, old, next } of hunks.reverse()) {
    if (next.some((line, index) => after[start - 1 + index] !== line)) {
      return null
    }
    before.splice(start - 1, next.length, ...old)
  }
  return hunks.length ? before : null
}

export function writtenSince(
  before: Map<string, string>,
  after: Map<string, string>
) {
  return [...after]
    .filter(([path, time]) => time && before.get(path) !== time)
    .map(([path]) => path)
}

export function onlyActive(
  { paths, active }: OpenFiles,
  isUnsaved: (path: string) => boolean
): OpenFiles {
  return {
    paths: paths.filter((path) => path === active || isUnsaved(path)),
    active,
  }
}
