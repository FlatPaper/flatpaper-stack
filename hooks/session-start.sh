#!/bin/sh
set -eu

models="${HOME:-}/.claude/flatpaper-stack/models.md"
if [ -r "$models" ] && grep -qiE '^[[:space:]]*session hook:[[:space:]]*off[[:space:]]*$' "$models"; then
  exit 0
fi
if [ "${1:-}" = codex ]; then
  plugin_root="${CLAUDE_PLUGIN_ROOT:-$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)}"
  printf 'Flatpaper-stack plugin root: %s\n' "$plugin_root"
  set -- "$plugin_root/hooks/session-start-context.md"
  if [ ! -t 0 ] && node -e '
    const { readFileSync } = require("node:fs");
    try { process.exitCode = JSON.parse(readFileSync(0, "utf8")).source === "compact" ? 0 : 1; }
    catch { process.exitCode = 1; }
  ' 2>/dev/null; then
    set -- "$@" "$plugin_root/hooks/session-compact-context.md"
  fi
  sed -e "s/flatpaper-stack:flatpaper-mode/\$flatpaper-stack:flatpaper-mode/g" \
    -e 's/CLAUDE\.md, AGENTS\.md/AGENTS.md/g' -e "s/call TaskList/use \`update_plan\`/" "$@"
  set -- --outside-claude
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
