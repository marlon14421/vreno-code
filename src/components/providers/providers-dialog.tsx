/**
 * Popup for connecting agents.
 */

import { PlugIcon } from "lucide-react"

import { ProviderList } from "@/components/providers/provider-list"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useApp } from "@/lib/store"

export function ProvidersDialog() {
  const open = useApp((state) => state.providersOpen)
  return (
    <Dialog
      open={open}
      onOpenChange={(providersOpen) => useApp.setState({ providersOpen })}
    >
      <DialogContent className="flex h-[min(36rem,85vh)] flex-col sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PlugIcon className="size-4" />
            Connect providers
          </DialogTitle>
          <DialogDescription>
            Agents on this computer are found automatically and use your own
            accounts.
          </DialogDescription>
        </DialogHeader>
        <ProviderList />
      </DialogContent>
    </Dialog>
  )
}
