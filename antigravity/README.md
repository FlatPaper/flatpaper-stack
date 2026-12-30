# Flatpaper stack for Antigravity

FlatPaper's agent workflow. Three ideas carry it:

1. Every task has a done check that can fail.
2. Proof comes from the real result, not the agent's word.
3. Long work leaves a decision trail you can audit in minutes.

## Use it

Name a skill in plain words:

```
use flatpaper-mode: fix the csv export dropping its last row. done means the 60k-row fixture exports every row. show me row counts before and after. no PR.
```

Ask "use flatpaper-help: which skill fits this?" for the full list.

## Models

Antigravity, Claude Code, and Codex share one role table and one settings file, `~/.claude/flatpaper-stack/models.md`. The same table applies whichever one is in charge. The flatpaper-mode spawning reference lists the exceptions under "Where main agents differ".

- A role set to `parent` runs as an Antigravity subagent on your chat's model.
- A role set to a `claude`, `codex`, or `gemini` model runs as a seat, which is one run of that command-line tool. Antigravity asks you to approve each launch, and the seat spends that account's quota.
- Some roles default to Claude. Install `claude` and sign in, or those roles run on your chat's model. On Linux, a Claude seat that may write also needs bubblewrap 0.11 or later, `bwrap`.
- A repository's `.agents/models.md` applies too.
- Ask "use the setup-flatpaper-stack skill" to change a role. The change applies to all three.

## What to know

- Your project's `AGENTS.md` or `GEMINI.md` wins over these skills.
- Nothing blocks an action. The cleanup steps before a PR are instructions.
- Subagents and review panels use the most quota. flatpaper-mode does small jobs directly. "Use the setup-flatpaper-stack skill" lets you move roles to a cheaper model.
- Handoff notes and run records live in `~/.gemini/flatpaper-stack/`. An update replaces the plugin's own folder. Antigravity can ask before it writes there.
- `watch-pr` needs Bun. `statechart` needs a recent Node, Bun, or Deno.

This folder is generated. Change the source in the flatpaper-stack repository and build again.
