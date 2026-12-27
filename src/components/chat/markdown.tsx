/**
 * Renders agent answers as Markdown. Links open in the system browser and remote images
 * are shown as links, so an answer can never load content on its own.
 */

import { isValidElement, memo } from "react"
import { CopyIcon } from "lucide-react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"

import { iconForLanguage, LanguageIcon } from "@/components/chat/language-icon"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { backend } from "@/lib/api"

function ExternalLink({
  href,
  children,
}: {
  href?: string
  children?: React.ReactNode
}) {
  if (!href || !/^https?:/i.test(href)) return <span>{children}</span>
  return (
    <a
      href={href}
      title={href}
      className="underline underline-offset-4"
      onClick={(event) => {
        event.preventDefault()
        void backend.openUrl(href)
      }}
    >
      {children}
    </a>
  )
}

function CodeBlock({ children }: { children?: React.ReactNode }) {
  const code = isValidElement<{ className?: string; children?: unknown }>(
    children
  )
    ? children.props
    : null
  const language = /language-(\S+)/.exec(code?.className ?? "")?.[1] ?? "text"
  const copy = async () => {
    await navigator.clipboard.writeText(String(code?.children ?? "").trimEnd())
    toast.add({ type: "success", title: "Copied" })
  }
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div className="flex items-center gap-2 border-b py-1 pr-1 pl-3 text-xs text-muted-foreground">
        <LanguageIcon icon={iconForLanguage(language)} />
        {language}
        <Button
          variant="ghost"
          size="icon-xs"
          className="ml-auto"
          aria-label="Copy code"
          onClick={() => void copy()}
        >
          <CopyIcon />
        </Button>
      </div>
      <pre>{children}</pre>
    </div>
  )
}

const components: Components = {
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  a: ({ href, children }) => (
    <ExternalLink href={href}>{children}</ExternalLink>
  ),
  img: ({ src, alt }) => (
    <ExternalLink href={typeof src === "string" ? src : undefined}>
      {alt || "Image"}
    </ExternalLink>
  ),
  table: ({ children }) => <Table>{children}</Table>,
  thead: ({ children }) => <TableHeader>{children}</TableHeader>,
  tbody: ({ children }) => <TableBody>{children}</TableBody>,
  tr: ({ children }) => <TableRow>{children}</TableRow>,
  th: ({ children }) => <TableHead>{children}</TableHead>,
  td: ({ children }) => (
    <TableCell className="whitespace-normal">{children}</TableCell>
  ),
}

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
})
