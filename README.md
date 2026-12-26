# ASDLC Dashboard

A desktop work board for a [beads](https://github.com/steveyegge/beads) issue database. Open a
folder that contains a `.beads` directory and its issues appear in five columns:

| Column      | Holds                                                                  |
| ----------- | ---------------------------------------------------------------------- |
| On hold     | Deferred and pinned issues                                             |
| Blocked     | Open issues with an open blocker, and the `blocked` status             |
| Ready       | Open issues with nothing blocking them                                 |
| In progress | `in_progress`, `hooked` and any custom status in the `wip` category    |
| Done        | Closed issues, limited to a recent window by default                   |

Click a card for its description, notes, links and comments; click an empty spot outside the
panel to close it. The panel's Graph button draws the issue's dependency graph, left to right from
the issue, with links colored by type; switch between what it depends on and what depends on it,
and click a box for that issue's details. Filter by text, type, priority, assignee, label, or open
epic or feature. The board reloads by itself a few seconds after anything writes to the database.
Open another window (`⌘N`) to watch a second folder side by side.

**New issue** creates an issue, and the **Edit** button in the details panel changes one: title,
type, priority, status, assignee, parent, labels, description, design, acceptance criteria and
notes. Saving an edit sends only the fields you changed, so it doesn't undo what an agent wrote to
another field in the meantime. If the same field changed while the form was open, the form says so
and a second Save overwrites it. bd records the change under your name, as it does in a terminal.

Reading goes through `bd --readonly ... --json`, so looking at a board never changes the database.
That also means it won't migrate an old database: if `bd` reports a schema mismatch, run any `bd`
write command in that repository first. Only creating and editing an issue run bd without
`--readonly`, as `bd create` and `bd update`.

## Requirements

- `bd` 1.x. The app looks for it on `PATH`, then in `/opt/homebrew/bin`, `/usr/local/bin`,
  `~/.local/bin`, `~/go/bin` and `~/bin`, because an app started from Finder gets a minimal `PATH`.
- Node with pnpm, and a Rust toolchain, to build.

## Development

```sh
pnpm install
pnpm tauri dev      # run the app
pnpm test           # frontend tests (vitest): the logic, and the UI against a fake backend
pnpm test:e2e       # builds the app and drives it against a real bd workspace; needs bd
pnpm build          # type-check and build the frontend

cd src-tauri
cargo test                 # backend unit tests
cargo test -- --ignored    # the tests against a real bd workspace
```

`pnpm test:e2e` opens the app's window for about half a minute. It is a separate build with its own app
identifier and storage, so it leaves your recent folders and settings alone. On Linux
without a display, run it as `xvfb-run -a pnpm test:e2e`.

The CI workflow (`.github/workflows/ci.yml`) runs all of these on every push to `main` and every
pull request: the end-to-end tests on macOS and Linux, the rest on Linux.

Keyboard: `/` focuses the filter, `C` creates an issue, `E` edits the one whose details are open,
`⌘↩` saves the form, `Esc` closes the form, the details panel and then the graph, `⌘R` reloads,
`⌘O` opens a folder, `⌘N` opens a new window, `⌘+` and `⌘−` zoom, `⌘0` resets the zoom. Use `Ctrl`
on Windows and Linux.

## Releasing

The Release workflow (`.github/workflows/release.yml`) builds installers for macOS (a universal
`.dmg`), Linux (`.deb`, `.rpm`, `.AppImage`) and Windows (`.msi`, setup `.exe`) and publishes them
as a GitHub release.

1. Set the new version in `src-tauri/tauri.conf.json`, which is where the installers take it from,
   and commit. Use a plain `X.Y.Z`: the `.msi` build rejects labels such as `-beta`.
2. Push a matching tag, `git tag v0.2.0 && git push origin v0.2.0`, or run the Release workflow
   from the Actions tab, which tags the commit it builds.

The workflow runs the CI checks first and builds nothing if they fail. The release stays a draft
until all three builds succeed; re-running the workflow reuses the draft.

The installers are not signed with a developer certificate. The macOS app is ad-hoc signed and not
notarized, so macOS blocks the first launch: allow it under System Settings → Privacy & Security →
Open Anyway. On Windows, SmartScreen warns once: choose More info → Run anyway.
