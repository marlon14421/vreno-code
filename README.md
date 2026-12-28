<div align="center">

<img src="public/logo.svg" alt="Vreno Code logo" width="96" height="96">

# Vreno Code

**One fast desktop window for every AI coding agent on your computer.**

[![License: MIT](docs/badges/license.svg)](LICENSE)
[![Latest release](docs/badges/download.svg)](https://github.com/marlon14421/vreno-code/releases/latest)
[![CI](https://github.com/marlon14421/vreno-code/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/marlon14421/vreno-code/actions/workflows/ci.yml)
[![Platforms: Windows, macOS, Linux](docs/badges/platforms.svg)](#project-status)
[![17 supported agents](docs/badges/agents.svg)](#supported-agents)
[![Pull requests welcome](docs/badges/pull-requests.svg)](CONTRIBUTING.md)

[![Tauri 2](docs/badges/tauri.svg)](https://tauri.app)
[![Rust 1.92 or newer](docs/badges/rust.svg)](https://www.rust-lang.org)
[![React 19](docs/badges/react.svg)](https://react.dev)
[![TypeScript 6](docs/badges/typescript.svg)](https://www.typescriptlang.org)
[![Tailwind CSS 4](docs/badges/tailwind.svg)](https://tailwindcss.com)
[![shadcn/ui](docs/badges/shadcn.svg)](https://ui.shadcn.com)

[Install](#install) ·
[Features](#features) ·
[Screenshots](#screenshots) ·
[Start time](#start-time) ·
[Supported agents](#supported-agents) ·
[Build from source](#build-from-source) ·
[Privacy](#privacy-and-accounts) ·
[Architecture](#architecture)

<img src="docs/images/chat.webp" alt="A chat in Vreno Code with edited files, a test run and the overview panel" width="900">

</div>

Vreno Code finds the coding agents you already have installed, connects to them and gives them one shared interface. You keep using your own accounts and subscriptions. The app has no account, no server and no telemetry of its own.

## Install

You need at least one [supported agent](#supported-agents) or access to a model server of your own.

### Windows

**[Download the installer (.exe)](https://github.com/marlon14421/vreno-code/releases/latest/download/Vreno-Code-windows-x64-setup.exe)** and open it. It installs the app for your user account, without admin rights.

Windows may show "Windows protected your PC", because the installer has no paid certificate yet. Choose "More info" and then "Run anyway".

Or install it with one command in PowerShell:

```powershell
irm https://raw.githubusercontent.com/marlon14421/vreno-code/main/scripts/install.ps1 | iex
```

### Linux

One command for x86_64 systems:

```sh
curl -fsSL https://raw.githubusercontent.com/marlon14421/vreno-code/main/scripts/install.sh | sh
```

Or download a package: [AppImage](https://github.com/marlon14421/vreno-code/releases/latest/download/Vreno-Code-linux-amd64.AppImage), [deb](https://github.com/marlon14421/vreno-code/releases/latest/download/Vreno-Code-linux-amd64.deb) or [rpm](https://github.com/marlon14421/vreno-code/releases/latest/download/Vreno-Code-linux-x86_64.rpm).

### macOS

One command for Apple silicon and Intel:

```sh
curl -fsSL https://raw.githubusercontent.com/marlon14421/vreno-code/main/scripts/install.sh | sh
```

Or download the [disk image](https://github.com/marlon14421/vreno-code/releases/latest/download/Vreno-Code-darwin-universal.dmg). The macOS version is added to a release a little later than the others. The app is not notarized by Apple yet, so macOS may block the disk image. The command avoids this.

You can read the scripts first: [install.ps1](scripts/install.ps1) and [install.sh](scripts/install.sh). All files are on the [releases page](https://github.com/marlon14421/vreno-code/releases/latest).

### Updates

The app looks for new versions on GitHub, downloads them in the background and checks their signature. They are installed when you choose to restart. You can turn this off in Settings, About.

## Features

### Agents and models

- **Automatic discovery.** Installed agents show up on their own, with their models, effort levels and usage limits.
- **Your own providers.** Add any server with an OpenAI compatible interface, such as OpenAI, OpenRouter, Z.ai, Ollama or LM Studio. A built-in agent gives these models files, commands, skills and MCP servers.
- **Auto.** Picks a connected model for each message, or lets several models share the work: one researches, one plans, one writes the code, one reviews.
- **Fallback.** Turn it on below the message. If a model fails or reaches its limit, an equally strong connected model carries on with the same task.
- **Keeps working in the background.** Closing the window leaves the app next to the clock. Its menu shows the version, running agents and limits, and is the place to quit.
- **One chat for all agents.** Switch the agent or model in the middle of a chat. The conversation so far is handed over.
- **Chats by activity.** Chats that work or wait for your answer come first, the others follow by day. Each one shows its agent and project, and a filter shows a single project.
- **Your old chats.** Sync the chats you started in Claude Code, Codex and other agents and continue them here.

### Working on code

- **You stay in control.** Approve edits and commands one by one, accept edits, plan only, or give full access. Questions of an agent appear in the same menu.
- **Every change visible.** Edited files, diffs, commands and their output appear right in the chat.
- **Branches and workspaces.** Switch branches, including those that only exist on GitHub, or let an agent work in its own Git worktree.
- **Environments and mentions.** Pass a `.env` file or a Python environment to the agent. Type `@` to mention files, folders and earlier chats.
- **SSH.** Save several connections with your SSH keys, a certain key file or a password. Agents, commands and files then run on the other computer.
- **Everything at the right edge.** The panel next to the chat shows your usage and limits, the changed files and what is set up for the agent.
- **Files, terminals and browser.** Browse the project, open several real shells in tabs and preview your app without leaving the window. Shells keep running while you do something else.

### Code mode

- **A real editor.** Switch from Chat to Code in the title bar. The editor engine and the code colors are the ones of VS Code, with tabs, search, minimap and several cursors. Drag a tab to an edge to split the editor.
- **AI next to your code.** The chat stays on the right, with the changes of the agent and a browser. A small box at the bottom left shows the model, its context and your limits. Add a file or the selected lines to the chat with `Ctrl` `L`.
- **AI Tracker.** Turn it on in the sidebar and the editor follows the AI while it writes. It switches to the written file, types every change live with a pointer and the name of the model, and keeps only that file open.
- **Autocomplete.** Knows types and functions across the files of TypeScript and JavaScript projects, understands HTML, CSS and JSON, and suggests known words in every other language.
- **Git.** Stage, compare, commit, push and pull.
- **Safe with agents.** Changes of an agent appear in the open file. If you have unsaved changes, the app asks instead of overwriting anything.
- **Made to your taste.** Six sets of code colors, a gliding cursor with fading letters, text size, automatic saving and more in Settings, Editor.

### Extensions

- **Skills, MCP servers and plugins in one place.** Those of all agents are found automatically.
- **Shared with every provider.** A skill or MCP server set up for one agent can be used by all of them.
- **Easy to add.** Add skills from GitHub, a folder or your own text, add MCP servers, and install plugins for Claude Code and Codex.

### Look and feel

- **Nine designs.** Standard, Winter, Blossom, Summer, Autumn, Forest, Ocean, Lavender and Mocha, each in light and dark. Winter is an event design with falling snow.
- **Dictation.** On Windows, the microphone in the prompt box opens the voice typing of the system.
- **Lightweight.** A Rust backend, the web view of your system and one process per running agent. The Windows installer is about 8 MB.

## Screenshots

**Code mode with the AI chat next to the editor**

<img src="docs/images/code.webp" alt="Code mode with file tree, editor and AI chat" width="900">

**Approve every command yourself**

<img src="docs/images/permission.webp" alt="Menu that asks whether the agent may run a command" width="900">

**Choose from the models of all connected agents**

<img src="docs/images/models.webp" alt="Model picker with the connected agents and their models" width="900">

**Winter, the first event design**

<img src="docs/images/winter.webp" alt="Winter design with snow, icicles and a landscape" width="900">

**All nine designs in dark mode**

<img src="docs/images/designs.webp" alt="The same chat in all nine designs" width="900">

The screenshots show the built-in demo agent.

## Start time

Measured on Windows 11 with an AMD Ryzen 5 5600X and 64 GB of memory. The values are the median of five starts.

| App | First window visible | Picture complete |
| --- | ---: | ---: |
| **Vreno Code 0.1.0** | **54 ms** | **1,876 ms** |
| Codex app 26.1218 | 1,774 ms | 4,347 ms |
| Difference | 1,720 ms faster | 2,471 ms faster |

- **First window visible** is the moment a window appears. It can still be empty.
- **Picture complete** is the moment from which at most 2 % of the pixels still change. This includes data that loads late, such as models and usage limits, so single starts vary: from 548 to 5,364 ms for Vreno Code and from 4,195 to 11,510 ms for the Codex app.
- Both apps had been started once before, so their files were already in memory. Both used existing data, and the Codex app had more chats to show.
- These are the results of one computer. They say nothing about how fast a model answers, because that depends on the provider.

Measure it on your own computer after building the app:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/measure-start.ps1
```

## Supported agents

| Agent | Connection |
| --- | --- |
| [Claude Code](https://code.claude.com) | Streaming JSON mode of the `claude` program |
| [Claude Desktop](https://claude.com/download) | The copy of Claude Code inside the app. It is found automatically and needs one sign-in of its own |
| [Codex](https://developers.openai.com/codex) | `codex app-server` |
| [Gemini CLI](https://geminicli.com), [Antigravity](https://antigravity.google), [OpenCode](https://opencode.ai), [Qwen Code](https://qwenlm.github.io/qwen-code-docs), [Kimi Code](https://moonshotai.github.io/kimi-code), [Grok Build](https://x.ai/cli), [GitHub Copilot](https://github.com/features/copilot/cli), [Cursor](https://cursor.com/docs/cli/acp), [goose](https://block.github.io/goose), [Cline](https://cline.bot/cli), [Kilo](https://kilo.ai), [Auggie](https://www.augmentcode.com), [Mistral Vibe](https://mistral.ai/products/vibe), [Junie](https://junie.jetbrains.com), [Kiro](https://kiro.dev/docs/cli/acp) | [Agent Client Protocol](https://agentclientprotocol.com) |

## Project status

Vreno Code is young. This is what has been tried so far:

| Area | State |
| --- | --- |
| Windows | Developed and tested here |
| Linux | Tuned for smooth scrolling and animations. Built and started on Arch based CachyOS, not every feature is tested yet |
| macOS | Intended to work, not tested yet |
| Claude Code and Codex | Tested with full tasks |
| Qwen Code | Discovery and connection tested |
| All other agents | Use the launch commands from the public ACP registry, not tested yet |
| Custom providers | Tested with a local test server |
| SSH | Tested with a local test server. The other computer needs a Unix shell, as on Linux and macOS |

Reports about other systems and agents are very welcome.

## Build from source

### Requirements

- [Node.js](https://nodejs.org) 22 or newer
- [Rust](https://rustup.rs) 1.92 or newer
- The [Tauri system packages](https://tauri.app/start/prerequisites/) for your platform

### Run it

```sh
git clone https://github.com/marlon14421/vreno-code.git
cd vreno-code
npm install
npm run app
```

### Build an installer

```sh
npm run app:build
```

The result is in `src-tauri/target/release/bundle`.

### On an NTFS drive under Linux

The build can stop with "No space left on device" although the drive has space. Put the build folder on a Linux drive instead:

```sh
CARGO_TARGET_DIR=$HOME/.cache/vreno-code-target npm run app
```

If you share the project folder with Windows, run `npm install` again after switching systems.

### Shortcuts

On macOS, use Command instead of Ctrl.

| Action | Keys |
| --- | --- |
| New chat | `Ctrl` `N` |
| Search chats | `Ctrl` `K` |
| Settings | `Ctrl` `,` |
| Toggle the sidebar | `Ctrl` `B` |
| Switch between chat and code | `Ctrl` `E` |
| Open a file, in code mode | `Ctrl` `P` |
| Toggle the terminal, in code mode | `Ctrl` `J` |
| Add code to the chat | `Ctrl` `L` |
| Stop the agent | `Esc` |
| Pick a skill | `/` |
| Mention a file, folder or chat | `@` |

## Privacy and accounts

- Vreno Code starts the original, unmodified agent programs. Sign-in happens in each agent's own terminal flow.
- It never reads, stores or forwards the sign-in data of installed agents.
- To list MCP servers, it reads the settings files of your agents. It never changes them itself and never shows or saves access data found there. Shared MCP servers, which is the default, are passed to the other agents on your computer with their access data. You can turn this off for each server or for all.
- Environments are only used when you pick them. Variables that control the agents themselves are skipped.
- The built-in browser runs separately and cannot call any function of the app.
- Chats and settings are stored in a SQLite database in the app data folder on your computer. Nothing is uploaded.
- API keys of your own providers are stored in the credential store of your system, never in the database.
- Synced chats are copied. The files of the agents are only read.
- SSH uses the `ssh` program and the keys of your system. A password you enter is kept in the credential store of your system and only given to the computer it was saved for. The fingerprint of a new computer has to be confirmed by you.
- Skills you add are copied to `~/.vreno-code/skills`. MCP servers you add are saved in the local database, and the values of their variables and headers in the credential store.
- Installing or removing a plugin runs the plugin command of Claude Code or Codex, so it also changes that agent outside this app. This only happens when you ask for it.
- Dictation uses the voice typing of Windows. Depending on your Windows settings, Microsoft processes your voice online. Vreno Code itself never opens the microphone.
- The app asks GitHub for new versions after the start and every six hours. Turn off automatic downloads in Settings, About, to stop this.
- What an agent sends to its vendor is covered by that vendor's terms.

## Architecture

```mermaid
flowchart LR
    UI["React interface"] -- commands --> Core["Rust backend"]
    Core -- events --> UI
    Core <-- "JSON lines" --> Agents["Agent programs"]
    Core <-- HTTP --> Providers["Custom providers"]
    Core <-- SSH --> Remote["Other computers"]
    Core --- Data[("Local SQLite database")]
```

| Path | Purpose |
| --- | --- |
| `src-tauri/src/providers.rs` | List of agents and how to find them |
| `src-tauri/src/agents/` | One driver per protocol, written as testable state machines |
| `src-tauri/src/extensions.rs` | Finds skills, MCP servers and plugins |
| `src-tauri/src/skills.rs`, `servers.rs`, `plugins.rs` | Adds and removes skills, MCP servers and plugins |
| `src/components/editor/` | Code mode with the editor, file tree and Git |
| `src-tauri/src/files.rs`, `git.rs` | Files and source control for the code mode |
| `src-tauri/src/project.rs`, `environment.rs` | Branches, workspaces, file list and environments |
| `src-tauri/src/native/` | Built-in agent for custom providers |
| `src-tauri/src/store.rs`, `keys.rs` | Local database and API keys |
| `src-tauri/src/import.rs` | Chat sync |
| `src-tauri/src/remote.rs`, `askpass.rs` | SSH connections and saved passwords |
| `src-tauri/src/session.rs` | Runs one agent process per chat |
| `src-tauri/src/events.rs` | Event format shared by all agents |
| `src-tauri/src/linux.rs` | Settings of the web view on Linux |
| `src-tauri/src/terminal.rs`, `src/components/panel/` | Terminals, project files and browser next to the chat |
| `src/components/shell/` | Sidebar, right panel, title bar and settings |
| `src/lib/store.ts`, `auto.ts` | App state and automatic model choice |
| `src/components/` | Interface, built with [shadcn/ui](https://ui.shadcn.com) |

To add an agent that speaks the Agent Client Protocol, add one entry to `providers.rs`.

## Development

| Command | Purpose |
| --- | --- |
| `npm run app` | Desktop app with live reload |
| `npm run dev` | Interface in a normal browser with a demo agent |
| `npm test` | Tests of the interface logic |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript |
| `cargo test` in `src-tauri` | Tests of the backend |

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) lists the checks to run and the conventions of the code.

## License

[MIT](LICENSE). Logos and icons from other projects are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Vreno Code is an independent project. It is not affiliated with or endorsed by the makers of the agents listed above. All product names belong to their owners.
