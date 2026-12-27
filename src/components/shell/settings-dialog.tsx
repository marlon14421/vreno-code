/**
 * Settings popup. Every change applies at once and is saved automatically.
 */

import { useState } from "react"
import {
  CodeIcon,
  type LucideIcon,
  BlocksIcon,
  BotIcon,
  FolderOpenIcon,
  InfoIcon,
  KeyboardIcon,
  PencilIcon,
  PlugIcon,
  PlusIcon,
  PuzzleIcon,
  ServerIcon,
  SettingsIcon,
  SquareTerminalIcon,
  WandSparklesIcon,
} from "lucide-react"

import {
  PluginList,
  ServerList,
  SkillList,
} from "@/components/extensions/extension-lists"
import { ProviderList } from "@/components/providers/provider-list"
import { DesignPicker } from "@/components/shell/design-picker"
import { Logo } from "@/components/shell/logo"
import { RemoveButton } from "@/components/shell/remove-button"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { Kbd } from "@/components/ui/kbd"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { toAddress } from "@/lib/address"
import { backend } from "@/lib/api"
import { MODES } from "@/lib/format"
import { isMac } from "@/lib/platform"
import { DEFAULT_SETTINGS, type SettingsSection, useApp } from "@/lib/store"
import type {
  SendKey,
  Settings,
  SshConnection,
  TypingAnimation,
} from "@/lib/types"
import { useUpdates } from "@/lib/updates"

import { version } from "../../../package.json"

const SECTIONS: { id: SettingsSection; label: string; icon: LucideIcon }[] = [
  { id: "general", label: "General", icon: SettingsIcon },
  { id: "agents", label: "Agents", icon: BotIcon },
  { id: "providers", label: "Providers", icon: PlugIcon },
  { id: "skills", label: "Skills", icon: WandSparklesIcon },
  { id: "servers", label: "MCP servers", icon: BlocksIcon },
  { id: "plugins", label: "Plugins", icon: PuzzleIcon },
  { id: "editor", label: "Editor", icon: CodeIcon },
  { id: "tools", label: "Tools", icon: SquareTerminalIcon },
  { id: "ssh", label: "SSH", icon: ServerIcon },
  { id: "shortcuts", label: "Shortcuts", icon: KeyboardIcon },
  { id: "about", label: "About", icon: InfoIcon },
]

export function SettingsDialog() {
  const open = useApp((state) => state.settingsOpen)
  const section = useApp((state) => state.settingsSection)
  return (
    <Dialog
      open={open}
      onOpenChange={(settingsOpen) => useApp.setState({ settingsOpen })}
    >
      <DialogContent className="block h-[min(34rem,85vh)] overflow-hidden p-0 sm:max-w-3xl">
        <DialogDescription className="sr-only">
          Change how Vreno Code looks and works
        </DialogDescription>
        <Tabs
          orientation="vertical"
          value={section}
          onValueChange={(settingsSection: SettingsSection) =>
            useApp.setState({ settingsSection })
          }
          className="h-full gap-0"
        >
          <div className="flex w-44 shrink-0 flex-col gap-3 border-r bg-sidebar p-3">
            <DialogTitle className="px-2 pt-1">Settings</DialogTitle>
            <TabsList className="w-full gap-0.5 bg-transparent p-0">
              {SECTIONS.map(({ id, label, icon: Icon }) => (
                <TabsTrigger
                  key={id}
                  value={id}
                  className="h-8 gap-2 px-2 data-active:border-transparent data-active:bg-sidebar-accent"
                >
                  <Icon />
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          <div className="mt-11 flex min-w-0 flex-1 flex-col overflow-y-auto px-6 pb-6">
            <TabsContent value="general">
              <General />
            </TabsContent>
            <TabsContent value="agents">
              <Agents />
            </TabsContent>
            <TabsContent value="providers" className="flex min-h-0">
              <ProviderList />
            </TabsContent>
            <TabsContent value="skills">
              <SkillList />
            </TabsContent>
            <TabsContent value="servers">
              <ServerList />
            </TabsContent>
            <TabsContent value="plugins">
              <PluginList />
            </TabsContent>
            <TabsContent value="editor">
              <Editor />
            </TabsContent>
            <TabsContent value="tools">
              <Tools />
            </TabsContent>
            <TabsContent value="ssh">
              <SshConnections />
            </TabsContent>
            <TabsContent value="shortcuts">
              <Shortcuts />
            </TabsContent>
            <TabsContent value="about">
              <About />
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

function Setting({
  id,
  label,
  description,
  children,
}: {
  id: string
  label: string
  description: string
  children: React.ReactNode
}) {
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      {children}
    </Field>
  )
}

function Choice<T extends string>({
  id,
  value,
  options,
  onChange,
}: {
  id: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => next && onChange(next as T)}
    >
      <SelectTrigger id={id} className="w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

function General() {
  const { theme, setTheme, design } = useTheme()
  const settings = useApp((state) => state.settings)
  const update = useApp((state) => state.updateSettings)
  const modifier = isMac ? "⌘" : "Ctrl"
  return (
    <FieldGroup>
      <Setting
        id="theme"
        label="Brightness"
        description="System follows your computer."
      >
        <ToggleGroup
          id="theme"
          variant="outline"
          size="sm"
          spacing={0}
          value={[theme]}
          onValueChange={([next]) => next && setTheme(next as typeof theme)}
        >
          <ToggleGroupItem value="system">System</ToggleGroupItem>
          <ToggleGroupItem value="light">Light</ToggleGroupItem>
          <ToggleGroupItem value="dark">Dark</ToggleGroupItem>
        </ToggleGroup>
      </Setting>
      <Field>
        <FieldLabel id="design">Design</FieldLabel>
        <FieldDescription>
          Every design has a light and a dark version. Event designs also bring
          their own effects.
        </FieldDescription>
        <DesignPicker labelledBy="design" />
      </Field>
      {design === "winter" && (
        <>
          <Setting
            id="effects"
            label="Winter effects"
            description="Snow, icicles and the landscape of the event design."
          >
            <Switch
              id="effects"
              checked={settings.eventEffects}
              onCheckedChange={(eventEffects) => update({ eventEffects })}
            />
          </Setting>
          <Setting
            id="motion"
            label="Animation"
            description="Lets the snow fall. Without it, the picture stands still."
          >
            <Switch
              id="motion"
              checked={settings.eventEffects && settings.eventMotion}
              disabled={!settings.eventEffects}
              onCheckedChange={(eventMotion) => update({ eventMotion })}
            />
          </Setting>
        </>
      )}
      <Setting
        id="size"
        label="Interface size"
        description="Makes text and controls smaller or larger."
      >
        <Choice
          id="size"
          value={String(settings.interfaceSize)}
          options={[90, 100, 110, 125].map((size) => ({
            value: String(size),
            label: `${size} %`,
          }))}
          onChange={(size) => update({ interfaceSize: Number(size) })}
        />
      </Setting>
      <Setting
        id="send"
        label="Send messages with"
        description="The other combination adds a new line."
      >
        <Choice<SendKey>
          id="send"
          value={settings.sendKey}
          options={[
            { value: "enter", label: "Enter" },
            { value: "modEnter", label: `${modifier} + Enter` },
          ]}
          onChange={(sendKey) => update({ sendKey })}
        />
      </Setting>
      <Setting
        id="keep-running"
        label="Keep running in the background"
        description="Closing the window hides it. The icon next to the clock opens it again or quits the app."
      >
        <Switch
          id="keep-running"
          checked={settings.keepRunning}
          onCheckedChange={(keepRunning) => update({ keepRunning })}
        />
      </Setting>
    </FieldGroup>
  )
}

function Agents() {
  const settings = useApp((state) => state.settings)
  const update = useApp((state) => state.updateSettings)
  return (
    <FieldGroup>
      <Setting
        id="mode"
        label="Permission for new chats"
        description="Full access can only be turned on inside a chat."
      >
        <Choice<Settings["newChatMode"]>
          id="mode"
          value={settings.newChatMode}
          options={(["ask", "edits", "plan"] as const).map((mode) => ({
            value: mode,
            label: MODES[mode].label,
          }))}
          onChange={(newChatMode) => update({ newChatMode })}
        />
      </Setting>
      <Setting
        id="thoughts"
        label="Show thoughts"
        description="Lists the thinking steps of the agent in the chat."
      >
        <Switch
          id="thoughts"
          checked={settings.showThoughts}
          onCheckedChange={(showThoughts) => update({ showThoughts })}
        />
      </Setting>
    </FieldGroup>
  )
}

const COLORS = [
  { value: "vscode", label: "VS Code" },
  { value: "github", label: "GitHub" },
  { value: "one", label: "One" },
  { value: "catppuccin", label: "Catppuccin" },
  { value: "nightOwl", label: "Night Owl" },
  { value: "vitesse", label: "Vitesse" },
]

const TYPING: { value: TypingAnimation; label: string }[] = [
  { value: "full", label: "Cursor and letters" },
  { value: "cursor", label: "Cursor only" },
  { value: "off", label: "Off" },
]

const EDITOR_SWITCHES = [
  [
    "autocomplete",
    "Autocomplete",
    "Suggests words, functions and types while you type.",
  ],
  ["autoSave", "Save automatically", "Saves a moment after you stop typing."],
  ["wordWrap", "Wrap long lines", "Shows long lines without scrolling."],
  ["minimap", "Minimap", "Shows a small overview of the file on the right."],
] as const

const sizes = (values: number[], unit: string) =>
  values.map((size) => ({ value: String(size), label: `${size} ${unit}` }))

function Editor() {
  const settings = useApp((state) => state.editorSettings)
  const update = useApp((state) => state.updateEditor)
  return (
    <FieldGroup>
      <Setting
        id="colors"
        label="Code colors"
        description="Each one has a light and a dark version."
      >
        <Choice
          id="colors"
          value={settings.colors}
          options={COLORS}
          onChange={(colors) => update({ colors })}
        />
      </Setting>
      <Setting
        id="typing"
        label="Typing animation"
        description="Lets the cursor glide and new letters fade in."
      >
        <Choice
          id="typing"
          value={settings.typing}
          options={TYPING}
          onChange={(typing) => update({ typing })}
        />
      </Setting>
      <Setting
        id="editor-size"
        label="Text size"
        description="Size of the code in the editor."
      >
        <Choice
          id="editor-size"
          value={String(settings.fontSize)}
          options={sizes([12, 13, 14, 15, 16, 18, 20], "px")}
          onChange={(size) => update({ fontSize: Number(size) })}
        />
      </Setting>
      <Setting
        id="tab-size"
        label="Tab size"
        description="Used when a file does not show its own."
      >
        <Choice
          id="tab-size"
          value={String(settings.tabSize)}
          options={sizes([2, 4, 8], "spaces")}
          onChange={(size) => update({ tabSize: Number(size) })}
        />
      </Setting>
      {EDITOR_SWITCHES.map(([name, label, description]) => (
        <Setting key={name} id={name} label={label} description={description}>
          <Switch
            id={name}
            checked={settings[name]}
            onCheckedChange={(on) => update({ [name]: on })}
          />
        </Setting>
      ))}
    </FieldGroup>
  )
}

function Tools() {
  const settings = useApp((state) => state.settings)
  const update = useApp((state) => state.updateSettings)
  const [page, setPage] = useState(settings.startPage)
  return (
    <FieldGroup>
      <Setting
        id="terminal-size"
        label="Terminal text size"
        description="Applies to open terminals too."
      >
        <Choice
          id="terminal-size"
          value={String(settings.terminalFontSize)}
          options={[11, 12, 13, 14, 16, 18].map((size) => ({
            value: String(size),
            label: `${size} px`,
          }))}
          onChange={(size) => update({ terminalFontSize: Number(size) })}
        />
      </Setting>
      <Setting
        id="start-page"
        label="Browser start page"
        description="For example the address of your dev server."
      >
        <Input
          id="start-page"
          className="w-56"
          value={page}
          spellCheck={false}
          onChange={(event) => setPage(event.target.value)}
          onBlur={() => {
            const startPage = toAddress(page) ?? DEFAULT_SETTINGS.startPage
            setPage(startPage)
            update({ startPage })
          }}
        />
      </Setting>
    </FieldGroup>
  )
}

function SshConnections() {
  const connections = useApp((state) => state.sshConnections)
  const openConnection = useApp((state) => state.openConnection)
  const removeConnection = useApp((state) => state.removeConnection)
  const edit = (editedConnection: SshConnection | "new") =>
    useApp.setState({ editedConnection })
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted-foreground">
        Work on projects on other computers. Agents, commands and files run
        there. Choose a connection in the prompt box of a chat.
      </p>
      <Button className="self-start" onClick={() => edit("new")}>
        <PlusIcon data-icon="inline-start" />
        Add connection
      </Button>
      <ItemGroup className="gap-1">
        {connections.map((connection) => (
          <Item key={connection.id} variant="muted" size="sm">
            <ItemContent className="min-w-0">
              <ItemTitle className="wrap-anywhere">{connection.name}</ItemTitle>
              <ItemDescription>
                {connection.host} {connection.path}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (!connection.path) return edit(connection)
                  openConnection(connection)
                  useApp.setState({ settingsOpen: false })
                }}
              >
                Open
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Edit ${connection.name}`}
                onClick={() => edit(connection)}
              >
                <PencilIcon />
              </Button>
              <RemoveButton
                name={connection.name}
                description="The connection and its saved password are deleted here. Nothing changes on the other computer."
                onRemove={() => removeConnection(connection.id)}
              />
            </ItemActions>
          </Item>
        ))}
      </ItemGroup>
    </div>
  )
}

function Shortcuts() {
  const sendKey = useApp((state) => state.settings.sendKey)
  const modifier = isMac ? "⌘" : "Ctrl"
  const shortcuts: [string, string][] = [
    ["New chat", `${modifier} N`],
    ["Search chats", `${modifier} K`],
    ["Settings", `${modifier} ,`],
    ["Toggle sidebar", `${modifier} B`],
    ["Switch between chat and code", `${modifier} E`],
    ["Open a file", `${modifier} P`],
    ["Save a file", `${modifier} S`],
    ["Add code to the chat", `${modifier} L`],
    ["Toggle the terminal", `${modifier} J`],
    ["Send message", sendKey === "enter" ? "Enter" : `${modifier} Enter`],
    ["New line", sendKey === "enter" ? "Shift Enter" : "Enter"],
    ["Stop the agent", "Esc"],
  ]
  return (
    <dl className="flex flex-col divide-y">
      {shortcuts.map(([label, keys]) => (
        <div key={label} className="flex items-center justify-between py-2.5">
          <dt>{label}</dt>
          <dd className="flex gap-1">
            {keys.split(" ").map((key) => (
              <Kbd key={key}>{key}</Kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function UpdateSettings() {
  const { state, version, percent, error, find, install } = useUpdates()
  const autoUpdate = useApp((app) => app.settings.autoUpdate)
  const update = useApp((app) => app.updateSettings)
  const text = {
    idle: "New versions come from GitHub.",
    checking: "Looking for a new version…",
    current: "You have the newest version.",
    loading: `Downloading version ${version}: ${percent} %`,
    ready: `Version ${version} is ready.`,
    failed: `The update did not work: ${error}`,
  }[state]
  return (
    <FieldGroup>
      <Setting id="updates" label="Updates" description={text}>
        <Button
          id="updates"
          variant={state === "ready" ? "default" : "outline"}
          disabled={state === "checking" || state === "loading"}
          onClick={() => void (state === "ready" ? install() : find())}
        >
          {state === "ready" ? "Restart and install" : "Check now"}
        </Button>
      </Setting>
      <Setting
        id="auto-update"
        label="Download updates automatically"
        description="They are installed when you restart the app."
      >
        <Switch
          id="auto-update"
          checked={autoUpdate}
          onCheckedChange={(on) => update({ autoUpdate: on })}
        />
      </Setting>
    </FieldGroup>
  )
}

function About() {
  const showData = async () => backend.reveal(await backend.dataFolder())
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <Logo className="size-14" />
        <div className="flex flex-col gap-1">
          <p className="text-lg font-semibold">Vreno Code</p>
          <p className="text-muted-foreground">
            Version {version} · MIT license
          </p>
        </div>
      </div>
      <UpdateSettings />
      <p className="max-w-prose text-muted-foreground">
        One desktop window for the coding agents on your computer. Chats and
        settings stay in a local database on this computer. Agents use your own
        accounts, and sign-in happens in their own programs.
      </p>
      <Button
        variant="outline"
        className="self-start"
        onClick={() => void showData()}
      >
        <FolderOpenIcon data-icon="inline-start" />
        Show data folder
      </Button>
    </div>
  )
}
