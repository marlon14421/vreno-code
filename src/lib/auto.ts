/**
 * Automatic model choice. A prompt is sorted into a kind of work, then the connected
 * models are ranked for it. Everything happens on this computer without asking a model.
 */

import type {
  Catalog,
  Limit,
  Model,
  ModelRef,
  Role,
  RoleChoice,
  Routing,
} from "@/lib/types"

export const AUTO = "auto"

export const ROLES: Record<Role, { label: string; description: string }> = {
  research: {
    label: "Research",
    description: "Looks through the project and collects facts",
  },
  plan: { label: "Plan", description: "Works out the steps" },
  code: { label: "Code", description: "Writes and runs the code" },
  review: { label: "Review", description: "Checks the result at the end" },
}

export const DEFAULT_ROUTING: Routing = {
  several: false,
  fallback: false,
  roles: { research: "auto", plan: "auto", code: "auto", review: "off" },
}

export type Task = Role | "quick"

export interface Candidate {
  providerId: string
  model: Model
}

interface Strength {
  pattern: RegExp
  quality: number
  coding: number
  speed: number
}

const STRENGTHS: Strength[] = [
  { pattern: /haiku/, quality: 66, coding: 68, speed: 95 },
  { pattern: /nano|tiny|\b[1-4]b\b/, quality: 40, coding: 38, speed: 97 },
  {
    pattern: /luna|mini\b|flash|lite|small|instant|air\b|fast|spark/,
    quality: 64,
    coding: 66,
    speed: 93,
  },
  { pattern: /fable|mythos/, quality: 99, coding: 95, speed: 25 },
  { pattern: /opus/, quality: 97, coding: 94, speed: 40 },
  { pattern: /astra/, quality: 97, coding: 93, speed: 38 },
  { pattern: /sonnet/, quality: 88, coding: 96, speed: 68 },
  { pattern: /codex/, quality: 86, coding: 95, speed: 60 },
  { pattern: /\bsol\b/, quality: 90, coding: 95, speed: 66 },
  { pattern: /terra/, quality: 80, coding: 82, speed: 78 },
  { pattern: /gemini.*(pro|ultra)/, quality: 92, coding: 88, speed: 50 },
  { pattern: /gpt|\bo[1-9]\b/, quality: 86, coding: 86, speed: 60 },
  { pattern: /glm|zai/, quality: 84, coding: 88, speed: 62 },
  { pattern: /kimi/, quality: 84, coding: 87, speed: 58 },
  { pattern: /grok/, quality: 86, coding: 84, speed: 62 },
  { pattern: /deepseek/, quality: 84, coding: 86, speed: 58 },
  { pattern: /qwen|coder/, quality: 78, coding: 84, speed: 62 },
  {
    pattern: /mistral|devstral|llama|minimax/,
    quality: 74,
    coding: 78,
    speed: 66,
  },
]

const UNKNOWN: Strength = { pattern: /./, quality: 60, coding: 60, speed: 60 }

const WORDS: [Task, RegExp][] = [
  [
    "review",
    /\b(review|audit|double.?check|code.?review|überprüf\w*|prüfe?)\b/i,
  ],
  [
    "plan",
    /\b(plan|architecture|design (a|the|an)|concept|strategy|roadmap|compare|trade.?offs?|architektur|konzept|strategie|entwirf|vergleiche?)\b/i,
  ],
  [
    "code",
    /\b(add|build|implement|create|write|fix|refactor|change|update|remove|rename|migrate|test|bug|error|crash|bau\w*|mach\w*|füge?|erstell\w*|schreib\w*|behebe?|änder\w*|entfern\w*|programmier\w*|fehler)\b/i,
  ],
  [
    "research",
    /\b(find|search|where|explain|understand|how does|what is|list|show me|look up|finde?|such\w*|wo|erklär\w*|versteh\w*|wie funktioniert|was ist|zeig\w*)\b/i,
  ],
]

export function classify(text: string): Task {
  const hit = WORDS.find(([, words]) => words.test(text))?.[0]
  if (hit) return hit
  return text.trim().length < 80 ? "quick" : "code"
}

function strengthOf({ id, name }: Model) {
  const text = `${id} ${name}`.toLowerCase()
  const known = STRENGTHS.find(({ pattern }) => pattern.test(text)) ?? UNKNOWN
  const version = Number(/(\d{1,2}(?:\.\d{1,2})?)/.exec(name)?.[1] ?? 0)
  return { ...known, version: Math.min(version, 20) / 10 }
}

function score(task: Task, model: Model) {
  const { quality, coding, speed, version } = strengthOf(model)
  switch (task) {
    case "plan":
    case "review":
      return quality + version
    case "code":
      return coding * 0.8 + speed * 0.2 + version
    case "research":
      return speed * 0.6 + quality * 0.4 + version
    case "quick":
      return speed * 0.75 + quality * 0.25 + version
  }
}

export function candidates(
  catalogs: Record<string, Catalog>,
  usable: string[],
  limits: Record<string, { fiveHour: Limit | null; weekly: Limit | null }>
): Candidate[] {
  const isFull = (id: string) =>
    [limits[id]?.fiveHour, limits[id]?.weekly].some(
      (limit) => (limit?.percent ?? 0) >= 97
    )
  const open = usable.filter((id) => !isFull(id))
  return (open.length ? open : usable).flatMap((providerId) => {
    const models = catalogs[providerId]?.models ?? []
    const named = models.filter(({ id }) => id !== "default")
    return (named.length ? named : models).map((model) => ({
      providerId,
      model,
    }))
  })
}

export function pickModel(task: Task, options: Candidate[]): Candidate | null {
  return options.reduce<Candidate | null>(
    (best, option) =>
      !best || score(task, option.model) > score(task, best.model)
        ? option
        : best,
    null
  )
}

const SAME_STRENGTH = 15
const ACCOUNT_PROBLEM =
  /limit|quota|credit|billing|payment|balance|too many requests|log(ged)?.?in|sign(ed)?.?in|auth(?!or\b)|api.?key|\b(401|402|403|429)\b/i

export function isAccountProblem(error: string | null) {
  return ACCOUNT_PROBLEM.test(error ?? "")
}

export function equalModel(
  failed: ModelRef,
  catalogs: Record<string, Catalog>,
  options: Candidate[]
): Candidate | null {
  const models = catalogs[failed.providerId]?.models ?? []
  const known = models.find(({ id }) => id === failed.modelId)
  const isVague = !known || known.id === "default"
  const others = isVague ? models.filter(({ id }) => id !== "default") : []
  const strengths = (others.length ? others : known ? [known] : []).map(
    strengthOf
  )
  if (strengths.length === 0) return null
  const wanted = strengths.reduce((best, next) =>
    next.quality + next.coding > best.quality + best.coding ? next : best
  )
  const distance = ({ providerId, model }: Candidate) => {
    const { quality, coding } = strengthOf(model)
    const gap =
      (Math.abs(quality - wanted.quality) + Math.abs(coding - wanted.coding)) /
      2
    return gap + (providerId === failed.providerId ? 1 : 0)
  }
  return options
    .filter(
      (option) =>
        distance(option) <= SAME_STRENGTH &&
        !(
          option.providerId === failed.providerId &&
          option.model.id === failed.modelId
        )
    )
    .reduce<Candidate | null>(
      (best, option) =>
        !best || distance(option) < distance(best) ? option : best,
      null
    )
}

export function takeOverPrompt(request: string, work: string, files: string[]) {
  const notes = [
    work && `What it wrote so far:\n${work}`,
    files.length &&
      `Files it already changed:\n${files.map((file) => `- ${file}`).join("\n")}`,
  ].filter(Boolean)
  if (notes.length === 0) return request
  return `${request}\n\nAnother model started this and had to stop. Check what is already done and carry on from there.\n\n${notes.join("\n\n")}`
}

export function effortFor(task: Task, { efforts, defaultEffort }: Model) {
  const wanted = {
    plan: ["high", "medium"],
    review: ["high", "medium"],
    code: ["medium", "high"],
    research: ["low", "medium"],
    quick: ["low", "medium"],
  }[task]
  return wanted.find((effort) => efforts.includes(effort)) ?? defaultEffort
}

export function resolveRole(
  role: Role,
  choice: RoleChoice,
  options: Candidate[]
): Candidate | null {
  if (choice === "off") return null
  if (choice === "auto") return pickModel(role, options)
  return findRef(choice, options) ?? pickModel(role, options)
}

function findRef({ providerId, modelId }: ModelRef, options: Candidate[]) {
  return options.find(
    (option) => option.providerId === providerId && option.model.id === modelId
  )
}

export function rolesFor(routing: Routing): Role[] {
  return (Object.keys(ROLES) as Role[]).filter(
    (role) => role === "code" || routing.roles[role] !== "off"
  )
}

export const STAGE_TITLE = "Task from the user:"

const JOBS: Record<Role, string> = {
  research:
    "Your job is only the research. Look through the project, and the web if you can, and collect what is needed for this task. Do not change anything. Reply with the facts: relevant files, how things work today and possible problems.",
  plan: "Your job is only the plan. Do not change anything and do not ask to start. Write the whole plan in your reply and not into a file: short, concrete steps another agent can follow.",
  code: "Your job is to carry this out now. Follow the plan unless you find a good reason not to, and say so in that case.",
  review:
    "Your job is the review. Check the changes that were just made against the task. Fix real mistakes and reply with a short verdict.",
}

export function stagePrompt(
  role: Role,
  request: string,
  results: { role: Role; text: string }[]
) {
  const earlier = results
    .filter(({ text }) => text)
    .map(({ role: from, text }) => `${ROLES[from].label}:\n${text}`)
  return [
    `${STAGE_TITLE}\n${request}`,
    ...(earlier.length
      ? [`Results of the earlier steps:\n\n${earlier.join("\n\n")}`]
      : []),
    JOBS[role],
  ].join("\n\n")
}
