---
name: setup-flatpaper-stack
description: Choose which model flatpaper-stack uses for each kind of subagent, in Antigravity, Claude Code, and Codex alike. Writes the shared settings file. Use for "set up flatpaper-stack", "flatpaper-stack models", or changing which model a flatpaper-stack role uses.
---

# Set up flatpaper-stack

Write `~/.claude/flatpaper-stack/models.md`. With `--repo`, write `<repo root>/.agents/models.md`, which is meant to be committed. Claude Code, Codex, and Antigravity all read these two files, so tell the user that a change applies to all of them. Setup is optional, because every role has a default.

## Values

Each value is `<provider>/<model>:<effort>`, or `parent:<effort>`. The efforts are `low`, `medium`, `high`, `xhigh`, and `max`.

- `parent`: the model the chat runs on.
- `claude/<alias>`: the aliases are `sonnet`, `opus`, `haiku`, and `fable`. Offer it only when `command -v claude` finds the tool. Do not offer `haiku` for a read-only role, because a read-only Haiku seat runs on Sonnet. On Linux, before offering it for a role that writes, also check `command -v bwrap` and `command -v socat`. `comment sicko` and `interrogate reviewers` write too.
- `codex/<model>`: offer it only when `command -v codex` finds the tool. Offer the `slug` of each entry in `~/.codex/models_cache.json` whose `visibility` is `list`, with the efforts in its `supported_reasoning_levels`. `codex/default` needs no list.
- `gemini/<model>`: offer it only when `command -v agy` and `command -v bwrap` find both. Take ids that start with `gemini` from `agy models`, without the effort suffix.

`arena runners`, `arena cross-judge pool`, `interrogate reviewers`, `trail reviewer`, and the three PR reviewer roles take a list, such as `parent:high, claude/sonnet:high`. [Spawning](../flatpaper-mode/references/spawning.md) says how each value runs here.

## Steps

1. Run `node ~/.gemini/config/plugins/flatpaper-stack/scripts/resolve-models.mjs --outside-claude` and read the settings file if it exists. The role names are the ones it prints.
2. Check which tools are installed. Install nothing and ask for no key.
3. If the user did not already name the roles and models, show the table and ask with `ask_question` which roles to change. Take no for an answer.
4. Show the lines you will write and what changes for the user, in one short table. Then change only those lines, one `<role>: <value>` line for each, and keep every other line. Delete a role's line to return it to its default. With `--repo`, keep any `providers:` line. Antigravity can ask the user before you write outside the workspace.
5. From the folder of the file you wrote, run the script in step 1 with `--check` added. It prints nothing when the settings are valid. Fix what it reports in your file, and report problems in the other layer.
6. If the project has no scripted way to drive the real app, offer once to make one with the **create-verification-skill** skill (`../create-verification-skill/SKILL.md`). If code there has a race or an invariant that tests rarely reach, offer the **create-formal-verification-skill** skill (`../create-formal-verification-skill/SKILL.md`) once too. Drop both on a no.

**Reply:** the roles that changed and the path of the file. Say that it applies from the next chat.
