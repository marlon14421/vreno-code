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

## Publishing a version

Only maintainers can do this. It needs the repository secret `TAURI_SIGNING_PRIVATE_KEY`, which signs the updates.

First describe the new version at the top of `CHANGELOG.md`. The app shows this text after the update, and the release uses it too. Commit it, then run:

```sh
npm version 0.1.1
git push --follow-tags
```

The release workflow publishes Windows and Linux first and adds macOS as soon as it is built. Installed apps find the new version on their own.
