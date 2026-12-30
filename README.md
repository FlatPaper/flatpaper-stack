# flatpaper-stack

A plugin for Claude Code and Codex CLI for agent work you can check and review later. It is FlatPaper's taste on poteto's [pstack](https://github.com/cursor/plugins/tree/main/pstack). I ported it to my developer environment, added features from [pstack-claude](https://github.com/michael-denyer/pstack-claude), and changed the parts I'd do differently.

Three ideas carry it:

1. Every task has a done check that can fail.
2. Proof comes from the real result, not the agent's word.
3. Long work leaves a decision trail you can audit in minutes.

## Prerequisites

**Required**

- [Claude Code](https://code.claude.com) or Codex CLI 0.180.0 or later.
- `git`.

**Recommended**

| Tool | Used for | Without it |
|---|---|---|
| [`gh`](https://cli.github.com), logged in | Reading PRs, issues, and history in `why`, `recall`, and PR work | Those steps say they couldn't check GitHub |
| Codex CLI 0.180.0 or later when Claude Code is the main session | Codex models for roles, including cross-family reviews in `arena`, `interrogate`, `architect`, and `show-me-your-work` | Those seats fall back to Claude or are skipped, and the skill says so |
| Claude CLI on `PATH` when Codex or Antigravity is the main agent | [Claude seats](skills/flatpaper-mode/references/spawning.md#claude-seats-outside-claude-code) for roles on `claude/*` | Bundled Claude roles run on the chat's model, and your `claude/*` lines are skipped |
| bubblewrap 0.11 or later, `bwrap`, on Linux | Claude seats that may write | Those seats cannot start, and the role falls back |
| `node` on `PATH` | Model resolution and the bundled seat runner | The session hook omits the model table, and bundled seats cannot start |
| Node 22.18+ (or 23.6+), Bun 1.1.5+, or Deno 2.0+ | `statechart` and the formal-verification skills | Those skills can't run |
| [`mise`](https://mise.jdx.dev) | `statechart` installs TLC and Java through it on the first TLA+ run, and Lean when it isn't found, which needs the network | `statechart` can't run in TLA+ mode |
| Lean v4.34.1 | `statechart` uses `lean` and `lake` at v4.34.1, found via `LEAN_SYSROOT` or `PATH`, else installed through `mise` | Lean mode can't run without one of those, or on a platform with no pinned `mise` asset, such as Windows |
| `ffmpeg` and a headless Chromium | `ketchup-video` | It gives the text catch-up only |
| Playwright, or the app's own browser test setup | `control-ui` | It builds a smaller harness, or stops and says why |
| `tmux` | `control-cli` | It falls back to a small PTY script |

The runner needs `codex exec --effort` and `-o`. Make sure `codex` is on the `PATH` that Claude Code starts with, including when you launch it from a GUI.

## Install

Load it from a local clone with a shell alias. Edits take effect on the next session.

```bash
git clone https://github.com/FlatPaper/flatpaper-stack ~/flatpaper-stack
alias claude='claude --plugin-dir ~/flatpaper-stack'
```

To use it in the IDE extension or the desktop app too, install it from the clone:

```bash
claude plugin marketplace add ~/flatpaper-stack
claude plugin install flatpaper-stack@flatpaper-stack --scope user
```

To set up flatpaper-stack, Codex and a model preset in one go, paste the prompt in [`docs/setup-prompt.md`](docs/setup-prompt.md) into Claude Code.

Optional: run `/flatpaper-stack:setup-flatpaper-stack` once to pick a model for each role. Without it, skills use the defaults in [`models.json`](models.json).

To add Codex models, install the Codex CLI, put `codex` on `PATH`, and run `codex login`. Flatpaper-stack calls the CLI through `<plugin>/scripts/seat/seat-run.mjs`. See [Codex seats](skills/flatpaper-mode/references/spawning.md#codex-seats) for usage and sandbox settings.

To add Gemini models on Linux, install the Antigravity CLI and bubblewrap 0.11 or later. Put `agy` and `bwrap` on `PATH`, and sign in with `agy login`. See [Antigravity seats](skills/flatpaper-mode/references/spawning.md#antigravity-seats).

## Install on Codex

```bash
codex plugin marketplace add FlatPaper/flatpaper-stack
codex plugin add flatpaper-stack@flatpaper-stack
```

Then trust the plugin hooks. Start `codex`, run `/hooks`, and trust the flatpaper-stack hooks. Until you do, Codex skips them without a warning. The model table, the helper check, and the PR check do not run. Hooks need trusting again after a plugin update changes them.

Start a new Codex session and type `$flatpaper-mode` to select `flatpaper-stack:flatpaper-mode` from the skill picker. Review and trust the plugin hooks with `/hooks`. `SessionStart` loads the resolved model table and routing. `PreToolUse` runs the helper check and PR check during flatpaper-mode. See [Run flatpaper-stack in Codex](skills/flatpaper-mode/references/codex-tools.md) for tool mappings and model routing. Run `$setup-flatpaper-stack` in Codex to choose role models.

## Use it in Antigravity

The same skills build into a plugin for Google's Antigravity. It has no hooks, and small jobs run without a subagent. It reads the same role table and `~/.claude/flatpaper-stack/models.md` as Claude Code and Codex. A role set to `parent` runs as an Antigravity subagent on the chat's model. Every other role runs as a seat.

```bash
node scripts/build-antigravity.mjs
agy plugin validate dist/antigravity --strict
agy plugin install dist/antigravity
```

Start a new Antigravity conversation, then type `use flatpaper-mode: <goal and done check>`. To update, pull, build, and install again. Details are in [docs/maintaining.md](docs/maintaining.md#antigravity-build).

## How to use it

```
/flatpaper-stack:flatpaper-mode fix the csv export dropping its last row. done means the 60k-row fixture exports every row. show me row counts before and after. no PR.
```

- [ ] Goal
- [ ] Done check
- [ ] Proof to show
- [ ] Constraints

More: [commands](docs/commands.md), [principles](docs/principles.md).

## Change a model default

To pick your own models, run `/flatpaper-stack:setup-flatpaper-stack`.
Run `/flatpaper-stack:setup-flatpaper-stack --repo` to write only repo overrides to `.agents/models.md`, which is meant to be committed.

Role choices use three layers, in order of increasing precedence: bundled `models.json`, user `~/.claude/flatpaper-stack/models.md`, and repository `.agents/models.md`. The repository root is the nearest ancestor of the current directory containing a `.git` file or directory. Missing files leave the lower layers in effect.

For a repo override, add role lines to `.agents/models.md` with the same format as the user file, for example `how explorer: claude/sonnet:medium`. An empty value selects no entries. A repo can restrict providers with `providers: claude`. `parent` is always allowed. When the list leaves out `claude`, bundled `claude/*` entries become `parent` at the same effort. If any entry is unusable, the resolver skips the whole line and tries the next layer. Codex entries require the `codex` CLI on `PATH`. Gemini entries require `agy` to start inside bubblewrap. Named Codex models and efforts are checked against the local Codex cache when it is readable.

On startup, resume, clear, and compaction, `hooks/session-start.sh` adds the resolved model table to the session context. Codex also runs the hook on fork. Claude Code, Codex, and Antigravity read the same three layers, so the same role table applies whichever one is the main agent. [Where main agents differ](skills/flatpaper-mode/references/spawning.md#where-main-agents-differ) lists the exceptions. Outside Claude Code, a `claude/*` entry runs as a Claude seat and needs `claude` on `PATH`. Without it, bundled `claude/*` entries resolve to `parent` at the same effort. `session hook: off` turns the table off with the rest of the hook's output. Run `node scripts/resolve-models.mjs` to see the effective table and skipped lines. For a Codex or Antigravity session, add `--outside-claude`. Run `node scripts/resolve-models.mjs --check` to validate configuration. The check reports provider restrictions only for repository lines. User lines blocked by repository providers still appear as skipped in the effective table. The check exits 0 in both cases. Valid configuration prints nothing. Problems print one JSON object with a `systemMessage` warning. The Claude Code `SessionStart` hook runs this check on startup, resume, and clear, even with `session hook: off`. Its JSON warning does not enter the model context.

To change the shipped defaults, edit `models.json`, then run `node scripts/stamp-models.mjs` to update the setup template. Skills name roles without copying their defaults.

After you change a skill's `disable-model-invocation` setting, run `node scripts/sync-codex-skill-policies.mjs` to update the Codex invocation policy.

## Pull upstream pstack changes

Commit your work first. Preview with `--dry-run`, run the sync, then run the tests. Fix anything the report lists. Details are in [docs/maintaining.md](docs/maintaining.md).

```bash
node scripts/sync.mjs <rev> --dry-run
node scripts/sync.mjs <rev>
node --test tests/*.test.mjs
```

## License

MIT. See [LICENSE](LICENSE). Portions are adapted from pstack, cursor-team-kit, and pstack-claude, all MIT.
