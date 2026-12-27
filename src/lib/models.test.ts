/**
 * Tests for finding the maker of a model from its name.
 */

import { expect, it } from "vitest"

import { makerOf } from "@/lib/models"

it.each([
  ["GPT-6.2-Sol", "codex", "openai"],
  ["Default (recommended)", "claude", "claude"],
  ["claude-opus-5.5", "claude", "claude"],
  ["google/gemma-4-31b-it:free", "custom-1", "gemma"],
  ["nvidia/nemotron-3-ultra-550b-a55b:free", "custom-1", "nvidia"],
  ["z-ai/glm-5.3:free", "custom-1", "zai"],
  ["Z.ai: GLM 5.3 (free)", "custom-1", "zai"],
  ["hf.co/AtomicChat/Qwen4-35B-A3B-Uncensored-GGUF:Q5_K_M", "qwen", "qwen"],
  ["deepseek-r1-distill-llama-70b", "custom-1", "deepseek"],
  ["meta-llama/llama-4-maverick", "custom-1", "meta"],
  ["llama3.3:70b", "custom-1", "meta"],
  ["o3-mini", "custom-1", "openai"],
  ["devstral-small", "vibe", "mistral"],
  ["kimi-k2.5", "custom-1", "kimi"],
  ["phi4", "custom-1", "microsoft"],
  ["my-own-model", "custom-1", null],
])("%s from %s", (model, provider, maker) => {
  expect(makerOf(model, provider)).toBe(maker)
})
