/**
 * Popup with what is new. It opens by itself once after an update, and at any time from the
 * title bar.
 */

import { Logo } from "@/components/shell/logo"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { parseChangelog, type Release } from "@/lib/changelog"
import { useApp } from "@/lib/store"

import source from "../../../CHANGELOG.md?raw"
import { version } from "../../../package.json"

const RELEASES = parseChangelog(source)

export function NewsDialog() {
  const open = useApp((state) => state.newsOpen)
  const [newest, ...older] = RELEASES
  return (
    <Dialog
      open={open}
      onOpenChange={(newsOpen) => useApp.setState({ newsOpen })}
    >
      <DialogContent className="flex max-h-[80vh] flex-col sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <Logo className="size-9 shrink-0" />
            <div className="flex flex-col gap-1">
              <DialogTitle>What&apos;s new?</DialogTitle>
              <DialogDescription>
                You are using version {version}.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        <div className="-mx-4 flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pb-2">
          <Notes release={newest} isNewest />
          {older.map((release) => (
            <Notes key={release.version} release={release} />
          ))}
        </div>
        <DialogFooter>
          <DialogClose render={<Button />}>Got it</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Notes({
  release: { version, topics },
  isNewest = false,
}: {
  release: Release
  isNewest?: boolean
}) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="flex items-center gap-2 font-medium">
        Version {version}
        {isNewest && <Badge>New</Badge>}
      </h3>
      {topics.map(({ title, items }) => (
        <div key={title} className="flex flex-col gap-1">
          <h4 className="text-sm">{title}</h4>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
