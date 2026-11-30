#!/bin/sh
set -eu

models="${HOME:-}/.claude/flatpaper-stack/models.md"
if [ -r "$models" ] && grep -qiE '^[[:space:]]*session hook:[[:space:]]*off[[:space:]]*$' "$models"; then
  exit 0
fi
cat "${CLAUDE_PLUGIN_ROOT}/hooks/session-start-context.md"
if [ "${1:-}" = compact ]; then
  cat "${CLAUDE_PLUGIN_ROOT}/hooks/session-compact-context.md"
fi
if resolved_models=$(node "${CLAUDE_PLUGIN_ROOT}/scripts/resolve-models.mjs" 2>/dev/null) && [ -n "$resolved_models" ]; then
  printf '%s\n' 'Resolved flatpaper-stack models. Use these role lines for every subagent spawn; do not read models files directly:'
  printf '%s\n' "$resolved_models"
fi
