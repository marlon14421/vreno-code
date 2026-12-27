/**
 * Sidebar entry that appears once a new version is ready. Asks first if agents are working.
 */

import { useState } from "react"
import { CircleArrowUpIcon } from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import { isRunning, useApp } from "@/lib/store"
import { useUpdates } from "@/lib/updates"

export function UpdateButton() {
  const state = useUpdates((updates) => updates.state)
  const version = useUpdates((updates) => updates.version)
  const install = useUpdates((updates) => updates.install)
  const [asking, setAsking] = useState(false)
  if (state !== "ready") return null

  const restart = () => {
    const app = useApp.getState()
    if (app.chats.some(({ id }) => isRunning(app, id))) setAsking(true)
    else void install()
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton className="text-primary" onClick={restart}>
        <CircleArrowUpIcon />
        <span>Restart for version {version}</span>
      </SidebarMenuButton>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restart now?</AlertDialogTitle>
            <AlertDialogDescription>
              At least one agent is still working and would be stopped.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Later</AlertDialogCancel>
            <AlertDialogAction onClick={() => void install()}>
              Restart
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SidebarMenuItem>
  )
}
