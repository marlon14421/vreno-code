/**
 * Microphone button of the prompt box. It opens the voice typing of Windows, which writes
 * straight into the text field.
 */

import { MicIcon } from "lucide-react"

import { InputGroupButton } from "@/components/ui/input-group"
import { toast } from "@/components/ui/toast"
import { backend } from "@/lib/api"
import { isWindows } from "@/lib/platform"

export function DictateButton({ onFocus }: { onFocus: () => void }) {
  if (!isWindows) return null
  const dictate = async () => {
    onFocus()
    try {
      await backend.openDictation()
    } catch (error) {
      toast.add({
        type: "error",
        title: "Voice typing could not be opened",
        description: String(error),
      })
    }
  }
  return (
    <InputGroupButton
      size="icon-xs"
      aria-label="Dictate"
      title={"Dictate\nOpens the voice typing of Windows, like Win + H."}
      onClick={() => void dictate()}
    >
      <MicIcon />
    </InputGroupButton>
  )
}
