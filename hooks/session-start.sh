#!/bin/sh
set -eu

models="${HOME:-}/.claude/flatpaper-stack/models.md"
if [ -r "$models" ] && grep -qiE '^[[:space:]]*session hook:[[:space:]]*off[[:space:]]*$' "$models"; then
  exit 0
fi
if [ "${1:-}" = codex ]; then
  set -- --codex-parent
  plugin_root="${CLAUDE_PLUGIN_ROOT:-$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)}"
  sed 's/flatpaper-stack:flatpaper-mode/$flatpaper-stack:flatpaper-mode/g; s/CLAUDE\.md, AGENTS\.md/AGENTS.md/g' "$plugin_root/hooks/session-start-context.md"
else
  plugin_root="$CLAUDE_PLUGIN_ROOT"
  cat "$plugin_root/hooks/session-start-context.md"
  if [ "${1:-}" = compact ]; then
    cat "$plugin_root/hooks/session-compact-context.md"
  fi
  set --
fi
if resolved_models=$(node "$plugin_root/scripts/resolve-models.mjs" "$@" 2>/dev/null) && [ -n "$resolved_models" ]; then
  printf '%s\n' 'Resolved flatpaper-stack models. Use these role lines for every subagent spawn; do not read models files directly:'
  printf '%s\n' "$resolved_models"
fi
