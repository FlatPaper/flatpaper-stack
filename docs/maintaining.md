# Maintaining flatpaper-stack

## Codex packaging

The Codex marketplace at `.agents/plugins/marketplace.json` points to the repository root. Codex loads the shared `skills/` and hooks through `.codex-plugin/plugin.json`. Keep the `version` in `.codex-plugin/plugin.json` and `.claude-plugin/plugin.json` in sync.

`hooks/codex-hooks.json` runs `hooks/session-start.sh codex`. The script passes `--outside-claude` to the model resolver. On the `compact` source, the hook also prints the reminder from `hooks/session-compact-context.md` with Codex tool names. Codex adds the command's plain stdout to the session context. The same hook file registers `PreToolUse` checks for the delegation guard and PR gate. The [Codex tool mapping](../skills/flatpaper-mode/references/codex-tools.md) covers tool names, model routing, and the steps that still require Claude Code.

When you change `disable-model-invocation` in a skill's frontmatter, run `node scripts/sync-codex-skill-policies.mjs`. The script keeps `agents/openai.yaml` in sync so those skills also require explicit invocation in Codex.

`hooks/hook-event.mjs` normalizes both platforms' `PreToolUse` input. It identifies Codex by `turn_id`. In Codex 0.180.0, shell commands reach hooks as `Bash` and patch edits as `apply_patch`. The delegation guard matches native spawn names by the `spawn_agent` suffix, including `multi_agent_v1spawn_agent`. Both checks inspect `write_stdin`. Codex puts `agent_id` on tool calls from native subagents. Set hook durations in seconds with `timeout`.

`hooks/codex-skills.mjs` reads Codex rollout `response_item` records. It recognizes native loads and completed shell reads from the plugin cache or the root in `CLAUDE_PLUGIN_ROOT`. If the variable is unset, it also accepts the root reported by `SessionStart` and the root that contains the hook. Claude Code keeps its existing transcript markers. Run `node --test tests/codex-plugin.test.mjs tests/delegation-guard.test.mjs tests/pr-gate.test.mjs` to check registration and input handling for both platforms.

## Model defaults

Bundled role defaults live in `models.json`. `node scripts/resolve-models.mjs` prints the effective table after user and repository overrides. On startup, resume, clear, and compaction, `hooks/session-start.sh` adds this table to the session context, unless `models.md` sets `session hook: off`.

The bundled runner lives at `scripts/seat/seat-run.mjs`. `scripts/seat/providers/index.mjs` registers `codex.mjs`, `claude.mjs`, and `agy.mjs`. Each provider calls its CLI on `PATH`. `wall.mjs` builds the bubblewrap arguments that contain `agy`, and `claude` when it may write on Linux. Each provider tells the wall what its CLI needs. Keep agent prompts in `skills/flatpaper-mode/codex-agents/` and seat policy in `skills/flatpaper-mode/references/spawning.md`. The optional setup preset lives at `skills/setup-flatpaper-stack/codex-models.md`.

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

`node scripts/build-antigravity.mjs` reads `skills/`, `agents/`, `scripts/seat/`, `models.json`, and the model resolver, and writes the whole plugin to `dist/antigravity/`, which Git ignores. Edit the source, never the output.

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
