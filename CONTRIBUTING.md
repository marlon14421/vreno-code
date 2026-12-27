# Contributing

Thanks for helping to improve Vreno Code.

## Before you open a pull request

```sh
npm run lint
npm run typecheck
npm test
cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

## Conventions

- Everything is written in English: code, interface text, comments and commits.
- Each source file starts with a short description. The code below it should explain itself, so there are no inline comments.
- Interface parts are built from the shadcn/ui components in `src/components/ui`.
- Protocol changes need a test in the matching driver.
- Never add code that reads or stores the sign-in data of an agent, or that shows secrets from MCP settings.
- New app commands must be listed in `src-tauri/build.rs` and `src-tauri/capabilities/default.json`.
