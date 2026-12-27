/**
 * Finds out who makes a model, so its logo can be shown. Names come from many servers and
 * are not uniform, so the first matching pattern wins.
 */

const MAKERS: [string, RegExp][] = [
  ["nousresearch", /\bhermes|\bnous/],
  ["nvidia", /nemotron|nvidia/],
  ["deepseek", /deepseek/],
  ["claude", /claude|\b(opus|sonnet|haiku|fable)\b/],
  ["gemma", /gemma/],
  ["gemini", /gemini/],
  ["qwen", /qwen|\bqwq|\bqvq/],
  ["zai", /\bglm|z-ai|\bz\.ai/],
  ["kimi", /kimi|moonshot/],
  ["mistral", /mistral|mixtral|codestral|devstral|magistral|ministral|pixtral/],
  ["grok", /grok|x-ai/],
  ["minimax", /minimax/],
  ["cohere", /cohere|\bcommand-[ar]|\baya\b/],
  ["microsoft", /\bphi-?\d|\bmicrosoft/],
  ["perplexity", /perplexity|\bsonar/],
  ["doubao", /doubao|\bseed-/],
  ["hunyuan", /hunyuan/],
  ["stepfun", /stepfun|\bstep-\d/],
  ["xiaomimimo", /\bmimo/],
  ["ibm", /granite/],
  ["nova", /\bnova-(micro|lite|pro|premier)|amazon/],
  ["yi", /\byi-|01-ai/],
  ["meta", /llama-?\d|meta-llama|\bllama\b/],
  ["openai", /openai\/|\bgpt|chatgpt|\bo[1345](-|\b)|codex/],
]

const DEFAULTS: Record<string, string> = {
  claude: "claude",
  "claude-desktop": "claude",
  codex: "openai",
  gemini: "gemini",
  qwen: "qwen",
  kimi: "kimi",
  grok: "grok",
  vibe: "mistral",
}

export function makerOf(model: string, providerId: string) {
  const name = model.toLowerCase()
  return (
    MAKERS.find(([, pattern]) => pattern.test(name))?.[0] ??
    DEFAULTS[providerId] ??
    null
  )
}
