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

## Other vendors' models

A role can also run on a Claude or Codex model, as a seat. A seat is one run of that vendor's command-line tool, started by the chat.

- Install `claude` or `codex` and sign in. On Linux, a Claude seat that may write also needs `bwrap` and `socat` on `PATH`.
- Ask "use the setup-flatpaper-stack skill" and pick **Mixed families**, which keeps coding on your chat's model and puts reviewers on Claude.
- Antigravity asks you to approve each seat launch.
- A seat spends the quota of that vendor's account.

By default every role stays on the chat's model family.

## What to know

- Your project's `AGENTS.md` or `GEMINI.md` wins over these skills.
- Nothing blocks an action. The cleanup steps before a PR are instructions.
- Subagents and review panels use the most quota. flatpaper-mode does small jobs directly. "Use the setup-flatpaper-stack skill" lets you move roles to a cheaper model tier.
- Settings, handoff notes, and run records live in `~/.gemini/flatpaper-stack/`. An update replaces the plugin's own folder. Antigravity can ask before it writes there.
- `watch-pr` needs Bun. `statechart` needs a recent Node, Bun, or Deno.

This folder is generated. Change the source in the flatpaper-stack repository and build again.
