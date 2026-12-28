/**
 * Open terminal tabs of every folder. The shells themselves live next to the panel.
 */

import { create } from "zustand"

export interface TerminalTab {
  id: string
  number: number
  hasEnded: boolean
}

export interface TerminalTabs {
  tabs: TerminalTab[]
  active: string | null
}

export const NO_TABS: TerminalTabs = { tabs: [], active: null }

export const useTerminalTabs = create<Record<string, TerminalTabs>>(() => ({}))

/** Adds a tab with the lowest free number and selects it. */
export function addTab({ tabs }: TerminalTabs, id: string): TerminalTabs {
  let number = 1
  while (tabs.some((tab) => tab.number === number)) number++
  return { tabs: [...tabs, { id, number, hasEnded: false }], active: id }
}

/** Removes a tab. If it was selected, the next one takes over, or else the one before. */
export function removeTab(
  { tabs, active }: TerminalTabs,
  id: string
): TerminalTabs {
  const index = tabs.findIndex((tab) => tab.id === id)
  const rest = tabs.filter((tab) => tab.id !== id)
  return {
    tabs: rest,
    active: active === id ? ((rest[index] ?? rest.at(-1))?.id ?? null) : active,
  }
}

export function endTab(
  { tabs, active }: TerminalTabs,
  id: string
): TerminalTabs {
  return {
    tabs: tabs.map((tab) => (tab.id === id ? { ...tab, hasEnded: true } : tab)),
    active,
  }
}

export function changeTabs(
  folder: string,
  change: (tabs: TerminalTabs) => TerminalTabs
) {
  useTerminalTabs.setState((state) => ({
    [folder]: change(state[folder] ?? NO_TABS),
  }))
}
