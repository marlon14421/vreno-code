/**
 * Code colors with the grammars and themes of VS Code. Grammars are loaded when a language is
 * first used. Backgrounds and controls take their colors from the design of the app.
 */

import { createHighlighterCore, type HighlighterCore } from "@shikijs/core"
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript"
import * as monaco from "monaco-editor"

import { cssColor } from "@/lib/css-color"

type Grammar = Parameters<HighlighterCore["loadLanguage"]>[0]
type Theme = Exclude<Parameters<HighlighterCore["loadTheme"]>[0], string>

const GRAMMARS: Record<string, () => Promise<{ default: unknown }>> = {
  typescript: () => import("@shikijs/langs/tsx"),
  javascript: () => import("@shikijs/langs/jsx"),
  json: () => import("@shikijs/langs/jsonc"),
  html: () => import("@shikijs/langs/html"),
  css: () => import("@shikijs/langs/css"),
  scss: () => import("@shikijs/langs/scss"),
  less: () => import("@shikijs/langs/less"),
  markdown: () => import("@shikijs/langs/markdown"),
  mdx: () => import("@shikijs/langs/mdx"),
  vue: () => import("@shikijs/langs/vue"),
  svelte: () => import("@shikijs/langs/svelte"),
  astro: () => import("@shikijs/langs/astro"),
  python: () => import("@shikijs/langs/python"),
  rust: () => import("@shikijs/langs/rust"),
  go: () => import("@shikijs/langs/go"),
  java: () => import("@shikijs/langs/java"),
  kotlin: () => import("@shikijs/langs/kotlin"),
  swift: () => import("@shikijs/langs/swift"),
  dart: () => import("@shikijs/langs/dart"),
  c: () => import("@shikijs/langs/c"),
  cpp: () => import("@shikijs/langs/cpp"),
  csharp: () => import("@shikijs/langs/csharp"),
  php: () => import("@shikijs/langs/php"),
  ruby: () => import("@shikijs/langs/ruby"),
  lua: () => import("@shikijs/langs/lua"),
  elixir: () => import("@shikijs/langs/elixir"),
  zig: () => import("@shikijs/langs/zig"),
  shell: () => import("@shikijs/langs/shellscript"),
  powershell: () => import("@shikijs/langs/powershell"),
  bat: () => import("@shikijs/langs/bat"),
  sql: () => import("@shikijs/langs/sql"),
  graphql: () => import("@shikijs/langs/graphql"),
  yaml: () => import("@shikijs/langs/yaml"),
  toml: () => import("@shikijs/langs/toml"),
  xml: () => import("@shikijs/langs/xml"),
  ini: () => import("@shikijs/langs/ini"),
  dockerfile: () => import("@shikijs/langs/docker"),
}

const EXTRA_LANGUAGES = [
  { id: "toml", extensions: [".toml"], filenames: ["Cargo.lock"] },
  { id: "vue", extensions: [".vue"] },
  { id: "svelte", extensions: [".svelte"] },
  { id: "astro", extensions: [".astro"] },
  { id: "zig", extensions: [".zig"] },
  {
    id: "ini",
    extensions: [".env", ".conf"],
    filenames: [".env", ".gitignore", ".npmrc", ".editorconfig"],
  },
]

const THEMES: Record<
  string,
  Record<"dark" | "light", () => Promise<{ default: unknown }>>
> = {
  vscode: {
    dark: () => import("@shikijs/themes/dark-plus"),
    light: () => import("@shikijs/themes/light-plus"),
  },
  github: {
    dark: () => import("@shikijs/themes/github-dark-default"),
    light: () => import("@shikijs/themes/github-light-default"),
  },
  one: {
    dark: () => import("@shikijs/themes/one-dark-pro"),
    light: () => import("@shikijs/themes/one-light"),
  },
  catppuccin: {
    dark: () => import("@shikijs/themes/catppuccin-mocha"),
    light: () => import("@shikijs/themes/catppuccin-latte"),
  },
  nightOwl: {
    dark: () => import("@shikijs/themes/night-owl"),
    light: () => import("@shikijs/themes/night-owl-light"),
  },
  vitesse: {
    dark: () => import("@shikijs/themes/vitesse-dark"),
    light: () => import("@shikijs/themes/vitesse-light"),
  },
}

const LONGEST_LINE = 5_000
const LANGUAGE_BITS = 0xff

let highlighter: Promise<HighlighterCore> | null = null
const providers = new Map<string, monaco.languages.EncodedTokensProvider>()
const registered = new Map<string, monaco.IDisposable>()

function getHighlighter() {
  highlighter ??= createHighlighterCore({
    themes: [],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })
  return highlighter
}

async function createProvider(language: string) {
  const shiki = await getHighlighter()
  const { default: grammar } = await GRAMMARS[language]()
  await shiki.loadLanguage(grammar as Grammar)
  const [{ name }] = (grammar as { name: string }[]).slice(-1)
  const parser = shiki.getLanguage(name)
  const id = monaco.languages.getEncodedLanguageId(language)
  type Rules = Parameters<typeof parser.tokenizeLine2>[1]
  class State implements monaco.languages.IState {
    readonly rules: Rules
    constructor(rules: Rules) {
      this.rules = rules
    }
    clone() {
      return new State(this.rules)
    }
    equals(other: monaco.languages.IState) {
      return other instanceof State && other.rules === this.rules
    }
  }
  const provider: monaco.languages.EncodedTokensProvider = {
    getInitialState: () => new State(null),
    tokenizeEncoded(line, state) {
      if (line.length > LONGEST_LINE) {
        return { tokens: new Uint32Array([0, id]), endState: state }
      }
      const result = parser.tokenizeLine2(line, (state as State).rules, 200)
      const { tokens } = result
      for (let index = 1; index < tokens.length; index += 2) {
        tokens[index] = ((tokens[index] & ~LANGUAGE_BITS) | id) >>> 0
      }
      return { tokens, endState: new State(result.ruleStack) }
    },
  }
  providers.set(language, provider)
  return provider
}

export function registerLanguages() {
  for (const language of EXTRA_LANGUAGES) monaco.languages.register(language)
  for (const language of Object.keys(GRAMMARS)) {
    monaco.languages.registerTokensProviderFactory(language, {
      create: () => createProvider(language),
    })
  }
}

function appColors(isDark: boolean): Record<string, string> {
  const background = cssColor("--background")
  const popover = cssColor("--popover")
  const foreground = cssColor("--foreground")
  const quiet = cssColor("--muted-foreground")
  const muted = cssColor("--muted")
  const border = cssColor("--border")
  const accent = cssColor("--primary")
  const isPlain = !document.documentElement.dataset.design
  const highlight = isPlain ? (isDark ? "#4f9ee8" : "#2f7fd0") : accent
  return {
    "editor.background": background,
    "editor.foreground": foreground,
    "editorGutter.background": background,
    "minimap.background": background,
    "editorCursor.foreground": accent,
    "editor.selectionBackground": `${highlight}55`,
    "editor.inactiveSelectionBackground": `${highlight}30`,
    "editor.wordHighlightBackground": `${highlight}30`,
    "editor.selectionHighlightBackground": `${highlight}25`,
    "editor.findMatchBackground": "#d18616aa",
    "editor.findMatchHighlightBackground": "#d1861644",
    "editor.lineHighlightBackground": `${muted}80`,
    "editor.lineHighlightBorder": "#00000000",
    "editorLineNumber.foreground": `${quiet}90`,
    "editorLineNumber.activeForeground": foreground,
    "editorIndentGuide.background1": `${quiet}28`,
    "editorIndentGuide.activeBackground1": `${quiet}70`,
    "editorBracketMatch.background": `${highlight}40`,
    "editorBracketMatch.border": "#00000000",
    "editorOverviewRuler.border": "#00000000",
    "editorWidget.background": popover,
    "editorWidget.foreground": foreground,
    "editorWidget.border": border,
    "editorHoverWidget.background": popover,
    "editorHoverWidget.border": border,
    "editorSuggestWidget.background": popover,
    "editorSuggestWidget.border": border,
    "editorSuggestWidget.foreground": foreground,
    "editorSuggestWidget.selectedBackground": muted,
    "editorSuggestWidget.selectedForeground": foreground,
    "editorSuggestWidget.highlightForeground": isPlain ? highlight : accent,
    "editorSuggestWidget.focusHighlightForeground": isPlain
      ? highlight
      : accent,
    "editorStickyScroll.background": background,
    "editorStickyScrollHover.background": muted,
    "input.background": background,
    "input.foreground": foreground,
    "input.border": border,
    focusBorder: accent,
    "widget.shadow": "#00000040",
    "menu.background": popover,
    "menu.foreground": foreground,
    "menu.selectionBackground": muted,
    "menu.selectionForeground": foreground,
    "menu.border": border,
    "quickInput.background": popover,
    "quickInput.foreground": foreground,
    "list.hoverBackground": muted,
    "list.focusBackground": muted,
    "list.focusForeground": foreground,
    "scrollbar.shadow": "#00000000",
    "scrollbarSlider.background": `${quiet}35`,
    "scrollbarSlider.hoverBackground": `${quiet}55`,
    "scrollbarSlider.activeBackground": `${quiet}70`,
  }
}

const loadedThemes = new Set<string>()

export async function applyColors(colors: string) {
  const root = document.documentElement
  const mode = root.classList.contains("dark") ? "dark" : "light"
  const design = root.dataset.design ?? "standard"
  const name = `vreno-${colors}-${design}-${mode}`
  const shiki = await getHighlighter()
  if (!loadedThemes.has(name)) {
    const { default: base } = await (THEMES[colors] ?? THEMES.vscode)[mode]()
    const theme = base as Theme & { colors?: Record<string, string> }
    const own = appColors(mode === "dark")
    await shiki.loadTheme({ ...theme, name, bg: own["editor.background"] })
    monaco.editor.defineTheme(name, {
      base: mode === "dark" ? "vs-dark" : "vs",
      inherit: true,
      rules: [],
      colors: own,
    })
    loadedThemes.add(name)
  }
  const { colorMap } = shiki.setTheme(name)
  monaco.editor.setTheme(name)
  monaco.languages.setColorMap(colorMap)
  for (const [language, provider] of providers) {
    registered.get(language)?.dispose()
    registered.set(
      language,
      monaco.languages.setTokensProvider(language, provider)
    )
  }
}
