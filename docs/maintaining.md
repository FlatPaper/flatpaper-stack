# Maintaining flatpaper-stack

## Model defaults

Bundled role defaults live in `models.json`. `node scripts/resolve-models.mjs` prints the effective table after user and repository overrides. On startup, resume, clear, and compaction, `hooks/session-start.sh` adds this table to the session context, unless `models.md` sets `session hook: off`.

Codex models require the [model-seats plugin](https://github.com/FlatPaper/model-seats), which owns the runtime and its `seat` skill. Keep flatpaper-stack's agent prompts in `skills/flatpaper-mode/codex-agents/` and its seat policy in `skills/flatpaper-mode/references/spawning.md`.

In skill prose, name only the role as "the `<role>` role". To change a bundled default, edit `models.json`, then run `node scripts/stamp-models.mjs` to update the models.md template in `setup-flatpaper-stack`.

`node --test tests/*.test.mjs` runs `stamp-models.mjs --check`. The check rejects unknown role references, leftover printed defaults, and a stale setup template. It also validates the catalog.

## Upstream sync

`scripts/sync.mjs` moves the pin in `sync/upstream.json` to a newer cursor/plugins commit. It maps upstream files through `sync/substitutions.json`, writes clean updates, and keeps the forks in `sync/forks.json`.

```bash
node scripts/sync.mjs <rev> --dry-run
node scripts/sync.mjs <rev>
node --test tests/*.test.mjs
```

| Exit | Meaning |
|---|---|
| 0 | Tree updated |
| 1 | Tree updated; the report lists follow-ups, such as a new upstream skill to review |
| 2 | Nothing written; the pin is unchanged |

To fix what the report names:

- A mechanical difference: add a rule to `substitutions.json`.
- A deliberate difference: add a `forks.json` entry with its `why`.
- A conflict: make the local file take upstream's change, then rerun with `--resolved <path>`.

`--remote <path>` reads a local clone instead of cloning. `FLATPAPER_UPSTREAM=<clone>` turns on the real-tree and replay tests.

### Change the config without moving the pin

After you edit `sync/upstream.json`, `sync/substitutions.json`, or `models.json`, run `node scripts/sync.mjs <pin-sha>` before you commit. The report header says `config changed`. Commit the config and the written files together.

After the config is committed, a file the sync would still write at the pin blocks the run as `at-pin-write`.

## Antigravity build

`node scripts/build-antigravity.mjs` reads `skills/` and `agents/` and writes the whole plugin to `dist/antigravity/`, which Git ignores. Edit the source, never the output.

| File | Holds |
|---|---|
| `antigravity/substitutions.json` | Text changes, in order, in the same form as `sync/substitutions.json`. Without `files`, a rule covers Markdown |
| `antigravity/replacements/` | Files written by hand because their content differs too much. A `{{source:## Heading}}` line copies that section from the original |
| `antigravity/copied.json` | Every source file that the build copies, with or without text changes. `--accept <path>` adds or removes a line |
| `antigravity/build.json` | Why each replacement exists and the hash of its source, the files left out, and the terms that must not survive |

The build writes nothing and names the cause when it finds one of these problems:

- A substitution matches nothing. The source text changed, so update the rule.
- The source of a replacement changed. Read the change, update the replacement, then run the build with `--accept <path>`.
- A source file appeared or vanished. Read the change, then run the build with `--accept <path>`.
- A forbidden term survives. Add a substitution, or add an `allowed` entry with its `why`.
- A path, role, or agent tool name does not exist.
- A role in `models.json` has no model in the replacement for `references/spawning.md`.
