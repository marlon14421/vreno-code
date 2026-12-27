/**
 * Asks before the app quits while files have unsaved changes.
 */

import { useEffect, useState } from "react"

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
import { backend } from "@/lib/api"
import { unsavedFiles } from "@/lib/editor"
import { baseName } from "@/lib/format"
import { connectTray } from "@/lib/tray"

export function UnsavedGuard() {
  const [files, setFiles] = useState<string[]>([])

  useEffect(
    () =>
      connectTray(() => {
        const unsaved = unsavedFiles()
        if (unsaved.length) setFiles(unsaved)
        else void backend.quitApp()
      }),
    []
  )

  return (
    <AlertDialog
      open={files.length > 0}
      onOpenChange={(open) => !open && setFiles([])}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Quit without saving?</AlertDialogTitle>
          <AlertDialogDescription>
            These files have unsaved changes: {files.map(baseName).join(", ")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Go back</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => void backend.quitApp()}
          >
            Quit anyway
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
