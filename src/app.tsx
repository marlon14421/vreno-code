/**
 * App layout and global keyboard shortcuts.
 */

import { useEffect, useLayoutEffect } from "react"

import { ChatView } from "@/components/chat/chat-view"
import { CustomProviderDialog } from "@/components/providers/custom-provider-dialog"
import { ProvidersDialog } from "@/components/providers/providers-dialog"
import { AppSidebar } from "@/components/shell/app-sidebar"
import { SearchDialog } from "@/components/shell/search-dialog"
import { SettingsDialog } from "@/components/shell/settings-dialog"
import { SidePanel } from "@/components/shell/side-panel"
import { SshDialog } from "@/components/shell/ssh-dialog"
import { TitleBar } from "@/components/shell/title-bar"
import { WinterScene } from "@/components/shell/winter-scene"
import { useTheme } from "@/components/theme-provider"
import { SidebarProvider } from "@/components/ui/sidebar"
import { currentFolder, useApp } from "@/lib/store"
import { watchUpdates } from "@/lib/updates"

function useShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey)
        return
      const key = event.key.toLowerCase()
      if (key === "n") useApp.getState().newChat()
      else if (key === "k") useApp.setState({ searchOpen: true })
      else if (key === ",") useApp.getState().openSettings()
      else return
      event.preventDefault()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])
}

function useFreshExtensions() {
  const ready = useApp((state) => state.ready)
  const folder = useApp(currentFolder)
  useEffect(() => {
    if (!ready) return
    const refresh = () => {
      void useApp.getState().refreshExtensions()
      void useApp.getState().refreshProject()
    }
    refresh()
    window.addEventListener("focus", refresh)
    return () => window.removeEventListener("focus", refresh)
  }, [ready, folder])
}

export function App() {
  const ready = useApp((state) => state.ready)
  const panelOpen = useApp((state) => state.panelOpen)
  const interfaceSize = useApp((state) => state.settings.interfaceSize)
  const effects = useApp((state) => state.settings.eventEffects)
  const isMoving = useApp((state) => state.settings.eventMotion)
  const { design } = useTheme()
  useEffect(watchUpdates, [])
  useShortcuts()
  useFreshExtensions()
  useEffect(() => {
    document.documentElement.style.fontSize = `${interfaceSize}%`
  }, [interfaceSize])
  const hasSnow = design === "winter" && effects
  useLayoutEffect(() => {
    const { dataset } = document.documentElement
    if (hasSnow) dataset.effects = "winter"
    else delete dataset.effects
    dataset.motion = isMoving ? "on" : "off"
  }, [hasSnow, isMoving])
  if (!ready) return null
  return (
    <SidebarProvider className="h-svh overflow-hidden">
      {hasSnow && <WinterScene isMoving={isMoving} />}
      <AppSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TitleBar />
        <main className="flex min-h-0 flex-1 border-t">
          <ChatView />
          {panelOpen && <SidePanel />}
        </main>
      </div>
      <ProvidersDialog />
      <SettingsDialog />
      <SearchDialog />
      <SshDialog />
      <CustomProviderDialog />
    </SidebarProvider>
  )
}
