/**
 * Menu above the prompt box while an agent waits for the user: approve an action or answer
 * its questions. Works with the mouse, the number keys and the arrow keys.
 */

import { useEffect, useRef, useState } from "react"
import {
  type LucideIcon,
  CircleQuestionMarkIcon,
  ShieldCheckIcon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { useApp } from "@/lib/store"
import type { PendingRequest, Question } from "@/lib/types"
import { cn } from "@/lib/utils"

const GUARD_MS = 500

interface Option {
  id: string
  label: string
  description?: string | null
  selected?: boolean
}

export function RequestMenu({ request }: { request: PendingRequest }) {
  return request.type === "permission" ? (
    <PermissionMenu request={request} />
  ) : (
    <QuestionMenu request={request} />
  )
}

function Frame({
  icon: Icon,
  title,
  badge,
  children,
}: {
  icon: LucideIcon
  title: string
  badge?: string | null
  children: React.ReactNode
}) {
  return (
    <section
      aria-label={title}
      data-slot="request-menu"
      data-surface="menu"
      className="flex flex-col gap-2 border bg-card p-3.5 text-sm"
    >
      <div className="flex items-start gap-2 font-medium">
        <Icon className="mt-0.5 size-4 shrink-0" />
        <span className="flex-1">{title}</span>
        {badge && <Badge variant="outline">{badge}</Badge>}
      </div>
      {children}
    </section>
  )
}

function OptionList({
  label,
  options,
  start,
  onPick,
}: {
  label: string
  options: Option[]
  start: number
  onPick: (id: string) => void
}) {
  const [active, setActive] = useState(start)
  const list = useRef<HTMLDivElement>(null)
  const [isReady, setIsReady] = useState(false)

  useEffect(() => {
    const timer = setTimeout(() => setIsReady(true), GUARD_MS)
    const focused = document.activeElement
    const isTyping =
      focused instanceof HTMLTextAreaElement && focused.value.length > 0
    if (!isTyping) list.current?.focus()
    return () => clearTimeout(timer)
  }, [])

  const pick = (index: number) => {
    const option = options[index]
    if (option && isReady) {
      setActive(index)
      onPick(option.id)
    }
  }

  return (
    <div
      ref={list}
      role="listbox"
      aria-label={label}
      aria-activedescendant={`option-${active}`}
      tabIndex={0}
      className="flex flex-col outline-none"
      onKeyDown={(event) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
        const number = Number(event.key)
        if (step) {
          setActive((active + step + options.length) % options.length)
        } else if (event.key === "Enter" || event.key === " ") {
          pick(active)
        } else if (number >= 1 && number <= options.length) {
          pick(number - 1)
        } else return
        event.preventDefault()
      }}
    >
      {options.map((option, index) => (
        <button
          key={option.id}
          id={`option-${index}`}
          type="button"
          role="option"
          aria-selected={option.selected ?? index === active}
          tabIndex={-1}
          className={cn(
            "flex items-start gap-2.5 rounded-md px-2 py-1.5 text-left",
            index === active && "bg-muted"
          )}
          onMouseMove={() => setActive(index)}
          onClick={() => pick(index)}
        >
          <Kbd
            className={cn(
              option.selected && "bg-primary text-primary-foreground"
            )}
          >
            {index + 1}
          </Kbd>
          <span className="flex flex-col">
            {option.label}
            {option.description && (
              <span className="text-xs text-muted-foreground">
                {option.description}
              </span>
            )}
          </span>
        </button>
      ))}
    </div>
  )
}

function PermissionMenu({
  request,
}: {
  request: Extract<PendingRequest, { type: "permission" }>
}) {
  const answer = useApp((state) => state.answer)
  return (
    <Frame icon={ShieldCheckIcon} title={request.title}>
      {request.detail && (
        <pre className="max-h-48 overflow-auto rounded-md bg-muted/50 p-2 font-mono text-xs leading-5 break-all whitespace-pre-wrap">
          {request.detail}
        </pre>
      )}
      <OptionList
        label={request.title}
        options={request.choices}
        start={Math.max(
          0,
          request.choices.findIndex(({ kind }) => kind === "allow")
        )}
        onPick={(choiceId) => answer(request.requestId, choiceId)}
      />
    </Frame>
  )
}

function QuestionMenu({
  request,
}: {
  request: Extract<PendingRequest, { type: "question" }>
}) {
  const answerQuestion = useApp((state) => state.answerQuestion)
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string[]>>({})
  const { questions, requestId } = request
  const question = questions[index]

  const next = (values: string[]) => {
    const all = { ...answers, [question.id]: values }
    setAnswers(all)
    if (index + 1 < questions.length) setIndex(index + 1)
    else answerQuestion(requestId, all)
  }

  if (!question) return null
  return (
    <Frame
      icon={CircleQuestionMarkIcon}
      title={question.text}
      badge={
        questions.length > 1
          ? `${index + 1} of ${questions.length}`
          : question.header
      }
    >
      <QuestionForm key={question.id} question={question} onAnswer={next} />
      <Button
        variant="ghost"
        size="xs"
        className="self-start text-muted-foreground"
        onClick={() => answerQuestion(requestId, {})}
      >
        Let the agent decide
      </Button>
    </Frame>
  )
}

function QuestionForm({
  question,
  onAnswer,
}: {
  question: Question
  onAnswer: (values: string[]) => void
}) {
  const [picked, setPicked] = useState<string[]>([])
  const [own, setOwn] = useState("")
  const values = own.trim() ? [...picked, own.trim()] : picked
  return (
    <>
      {question.options.length > 0 && (
        <OptionList
          label={question.text}
          start={0}
          options={question.options.map(({ label, description }) => ({
            id: label,
            label,
            description,
            selected: question.multiple ? picked.includes(label) : undefined,
          }))}
          onPick={(label) => {
            if (!question.multiple) return onAnswer([label])
            setPicked((known) =>
              known.includes(label)
                ? known.filter((entry) => entry !== label)
                : [...known, label]
            )
          }}
        />
      )}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (values.length) onAnswer(values)
        }}
      >
        <Input
          type={question.secret ? "password" : "text"}
          autoComplete="off"
          value={own}
          aria-label="Your own answer"
          placeholder="Your own answer"
          onChange={(event) => setOwn(event.target.value)}
        />
        <Button type="submit" disabled={values.length === 0}>
          Send
        </Button>
      </form>
    </>
  )
}
