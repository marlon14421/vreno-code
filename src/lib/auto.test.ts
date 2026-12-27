/**
 * Tests for the automatic model choice.
 */

import { describe, expect, it } from "vitest"

import {
  candidates,
  classify,
  DEFAULT_ROUTING,
  pickModel,
  resolveRole,
  rolesFor,
  stagePrompt,
} from "@/lib/auto"
import type { Catalog, Model, Routing } from "@/lib/types"

const model = (id: string, name = id): Model => ({
  id,
  name,
  description: null,
  efforts: [],
  defaultEffort: null,
  contextWindow: null,
  isDefault: false,
})

const catalog = (...names: string[]): Catalog => ({
  models: names.map((name) => model(name)),
  modes: ["ask"],
})

const catalogs = {
  claude: catalog("default", "Opus 5.5", "Sonnet 5.5", "Haiku 5.5"),
  codex: catalog("GPT-6.3-Astra", "GPT-6.2-Sol", "GPT-6 Luna"),
}

const all = candidates(catalogs, ["claude", "codex"], {})

describe("classify", () => {
  it.each([
    ["Fix the login bug", "code"],
    ["Mach einen Button in die Sidebar", "code"],
    ["Plan the new architecture", "plan"],
    ["Where is the session created?", "research"],
    ["Erkläre mir diese Datei", "research"],
    ["Danke!", "quick"],
  ])("%s is %s", (text, task) => {
    expect(classify(text)).toBe(task)
  })
})

describe("model choice", () => {
  it("uses strong models for plans, coding models for code, fast ones for research", () => {
    expect(pickModel("plan", all)?.model.id).toMatch(/Opus|Astra/)
    expect(pickModel("code", all)?.model.id).toMatch(/Sonnet|Sol/)
    expect(pickModel("research", all)?.model.id).toMatch(/Haiku|Luna/)
  })

  it("skips providers whose limit is used up and vague default entries", () => {
    const full = { percent: 100, resetsAt: null }
    const left = candidates(catalogs, ["claude", "codex"], {
      claude: { fiveHour: full, weekly: null },
    })
    expect(left.every(({ providerId }) => providerId === "codex")).toBe(true)
    expect(all.some(({ model: { id } }) => id === "default")).toBe(false)
  })

  it("respects fixed roles and falls back when a model is gone", () => {
    const fixed = { providerId: "codex", modelId: "GPT-6 Luna" }
    expect(resolveRole("code", fixed, all)?.model.id).toBe("GPT-6 Luna")
    const gone = { providerId: "x", modelId: "y" }
    expect(resolveRole("code", gone, all)).not.toBeNull()
    expect(resolveRole("review", "off", all)).toBeNull()
  })
})

describe("several models", () => {
  it("runs every step that is not turned off, and always the code step", () => {
    expect(rolesFor(DEFAULT_ROUTING)).toEqual(["research", "plan", "code"])
    const roles = { ...DEFAULT_ROUTING.roles, research: "off", code: "off" }
    expect(rolesFor({ several: true, roles } as Routing)).toEqual([
      "plan",
      "code",
    ])
  })

  it("passes earlier results on", () => {
    const prompt = stagePrompt("code", "Do it", [
      { role: "plan", text: "1. Start" },
    ])
    expect(prompt).toContain("Task from the user:\nDo it")
    expect(prompt).toContain("Plan:\n1. Start")
  })
})
