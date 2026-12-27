/**
 * Layout of the open files. The editor area is a tree: a pane has tabs, a split puts panes or
 * other splits next to each other. All functions return a new layout.
 */

import type {
  FileLayout,
  FileNode,
  FilePane,
  FileSplit,
  OpenFiles,
} from "@/lib/types"

export type Edge = "left" | "right" | "top" | "bottom"
export type Zone = Edge | "center"

export interface Area {
  x: number
  y: number
  width: number
  height: number
}

export interface Divider {
  split: FileSplit
  index: number
  area: Area
  length: number
}

const EDGE_SHARE = 0.28
const MIN_SHARE = 0.1

export const NO_LAYOUT: FileLayout = {
  focus: "main",
  root: { id: "main", paths: [], active: null },
}

export function isSplit(node: FileNode): node is FileSplit {
  return "children" in node
}

export function toLayout(saved: FileLayout | OpenFiles): FileLayout {
  if ("root" in saved) return saved
  const { paths, active } = saved
  return { focus: "main", root: { id: "main", paths, active } }
}

export function panesOf(node: FileNode): FilePane[] {
  return isSplit(node) ? node.children.flatMap(panesOf) : [node]
}

export function focusedPane({ root, focus }: FileLayout): FilePane {
  const panes = panesOf(root)
  return panes.find(({ id }) => id === focus) ?? panes[0]
}

export function allPaths({ root }: FileLayout) {
  return [...new Set(panesOf(root).flatMap(({ paths }) => paths))]
}

function mapPanes(
  node: FileNode,
  change: (pane: FilePane) => FileNode
): FileNode {
  if (!isSplit(node)) return change(node)
  const children = node.children.map((child) => mapPanes(child, change))
  return children.every((child, index) => child === node.children[index])
    ? node
    : { ...node, children }
}

function tidy(node: FileNode): FileNode | null {
  if (!isSplit(node)) return node.paths.length ? node : null
  const children: FileNode[] = []
  const sizes: number[] = []
  node.children.forEach((child, index) => {
    const kept = tidy(child)
    if (!kept) return
    if (isSplit(kept) && kept.direction === node.direction) {
      children.push(...kept.children)
      sizes.push(...kept.sizes.map((size) => size * node.sizes[index]))
    } else {
      children.push(kept)
      sizes.push(node.sizes[index])
    }
  })
  if (children.length < 2) return children[0] ?? null
  const total = sizes.reduce((sum, size) => sum + size, 0)
  return { ...node, children, sizes: sizes.map((size) => size / total) }
}

function finished(root: FileNode, focus: string): FileLayout {
  const next = tidy(root)
  if (!next) return NO_LAYOUT
  const panes = panesOf(next)
  return {
    root: next,
    focus: panes.some(({ id }) => id === focus) ? focus : panes[0].id,
  }
}

export function without({ paths, active }: OpenFiles, path: string): OpenFiles {
  const index = paths.indexOf(path)
  const rest = paths.filter((entry) => entry !== path)
  if (active !== path) return { paths: rest, active }
  return { paths: rest, active: rest[Math.min(index, rest.length - 1)] ?? null }
}

export function changePanes(
  { root, focus }: FileLayout,
  change: (pane: FilePane) => OpenFiles
): FileLayout {
  return finished(
    mapPanes(root, (pane) => ({ ...pane, ...change(pane) })),
    focus
  )
}

export function closeTab(layout: FileLayout, path: string, paneId?: string) {
  return changePanes(layout, (pane) =>
    paneId === undefined || pane.id === paneId ? without(pane, path) : pane
  )
}

export function openTab(
  layout: FileLayout,
  path: string,
  paneId?: string
): FileLayout {
  const current = focusedPane(layout)
  const target =
    paneId ??
    (current.paths.includes(path)
      ? current.id
      : (panesOf(layout.root).find(({ paths }) => paths.includes(path))?.id ??
        current.id))
  return {
    focus: target,
    root: mapPanes(layout.root, (pane) =>
      pane.id === target
        ? {
            ...pane,
            paths: pane.paths.includes(path)
              ? pane.paths
              : [...pane.paths, path],
            active: path,
          }
        : pane
    ),
  }
}

export function moveTab(
  layout: FileLayout,
  path: string,
  from: string | null,
  to: string,
  index?: number
): FileLayout {
  const moved = mapPanes(layout.root, (pane) => {
    if (pane.id !== to)
      return pane.id === from ? { ...pane, ...without(pane, path) } : pane
    const old = pane.paths.indexOf(path)
    const rest = pane.paths.filter((entry) => entry !== path)
    const wanted = index ?? (old === -1 ? rest.length : old)
    const at =
      index !== undefined && old !== -1 && old < index ? wanted - 1 : wanted
    return { ...pane, paths: rest.toSpliced(at, 0, path), active: path }
  })
  return finished(moved, to)
}

export function splitPane(
  layout: FileLayout,
  path: string,
  from: string | null,
  to: string,
  edge: Edge,
  id: string
): FileLayout {
  const direction = edge === "left" || edge === "right" ? "row" : "column"
  const isFirst = edge === "left" || edge === "top"
  const added: FilePane = { id, paths: [path], active: path }
  const root = mapPanes(layout.root, (pane) => {
    const isLast = pane.paths.length === 1
    const left =
      pane.id === from && !(isLast && from === to)
        ? { ...pane, ...without(pane, path) }
        : pane
    if (pane.id !== to) return left
    return {
      id: `split-${id}`,
      direction,
      sizes: [0.5, 0.5],
      children: isFirst ? [added, left] : [left, added],
    }
  })
  return finished(root, id)
}

export function resizeSplit(
  layout: FileLayout,
  splitId: string,
  index: number,
  share: number
): FileLayout {
  const resize = (node: FileNode): FileNode => {
    if (!isSplit(node)) return node
    if (node.id !== splitId) {
      return { ...node, children: node.children.map(resize) }
    }
    const both = node.sizes[index] + node.sizes[index + 1]
    const least = Math.min(MIN_SHARE, both / 2)
    const first = Math.min(both - least, Math.max(least, share))
    return {
      ...node,
      sizes: node.sizes.with(index, first).with(index + 1, both - first),
    }
  }
  return { ...layout, root: resize(layout.root) }
}

export function renamePaths(
  layout: FileLayout,
  from: string,
  to: string
): FileLayout {
  const move = (path: string) => {
    if (path === from) return to
    const rest = path.startsWith(from) ? path.slice(from.length) : ""
    return /^[\\/]/.test(rest) ? to + rest : path
  }
  return changePanes(layout, ({ paths, active }) => ({
    paths: paths.map(move),
    active: active && move(active),
  }))
}

export function placesOf(root: FileNode) {
  const panes: { pane: FilePane; area: Area }[] = []
  const dividers: Divider[] = []
  const place = (node: FileNode, area: Area) => {
    if (!isSplit(node)) {
      panes.push({ pane: node, area })
      return
    }
    let start = 0
    node.children.forEach((child, index) => {
      const size = node.sizes[index]
      const isRow = node.direction === "row"
      if (index > 0)
        dividers.push({
          split: node,
          index: index - 1,
          length: isRow ? area.width : area.height,
          area: isRow
            ? { ...area, x: area.x + area.width * start, width: 0 }
            : { ...area, y: area.y + area.height * start, height: 0 },
        })
      place(
        child,
        isRow
          ? {
              ...area,
              x: area.x + area.width * start,
              width: area.width * size,
            }
          : {
              ...area,
              y: area.y + area.height * start,
              height: area.height * size,
            }
      )
      start += size
    })
  }
  place(root, { x: 0, y: 0, width: 1, height: 1 })
  return { panes, dividers }
}

export function zoneAt(area: Area, x: number, y: number): Zone {
  const across = (x - area.x) / area.width
  const down = (y - area.y) / area.height
  const distances: [Edge, number][] = [
    ["left", across],
    ["right", 1 - across],
    ["top", down],
    ["bottom", 1 - down],
  ]
  const [edge, distance] = distances.reduce((best, next) =>
    next[1] < best[1] ? next : best
  )
  return distance < EDGE_SHARE ? edge : "center"
}
