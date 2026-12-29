export const codexHome = "/fixture/codex-home";
export const cachePlugin = `${codexHome}/plugins/cache/flatpaper-stack/flatpaper-stack/0.13.0`;

export const codexFields = {
  turn_id: "turn-1",
  hook_event_name: "PreToolUse",
  model: "gpt-5.5",
  permission_mode: "default",
  tool_use_id: "call-1",
};

export function loadedSkill(name, plugin = cachePlugin) {
  return {
    type: "response_item", payload: { type: "message", role: "user", content: [{
      type: "input_text", text: `<skill>\n<name>flatpaper-stack:${name}</name>\n<path>${plugin}/skills/${name}/SKILL.md</path>\n# Skill instructions\n</skill>`,
    }] },
  };
}

export function sessionStartRoot(root) {
  return { type: "response_item", payload: { type: "message", role: "user", content: [
    { type: "input_text", text: `Flatpaper-stack plugin root: ${root}\n` },
  ] } };
}

export function skillRead(name, exitCode = 0, { cmd = `cat '${cachePlugin}/skills/${name}/SKILL.md'`, command, workdir, tool = "exec_command" } = {}) {
  const call_id = `read-${name}`;
  const args = command === undefined ? { cmd, workdir } : { command, workdir };
  const output = tool === "shell_command" ? `Exit code: ${exitCode}\nWall time: 0.01 seconds\nTotal output lines: 1\nOutput:\n# Skill instructions`
    : `Chunk ID: fixture\nWall time: 0.01 seconds\nProcess exited with code ${exitCode}\nFinal output:\n# Skill instructions`;
  return [
    { type: "response_item", payload: { type: "function_call", name: tool, call_id, arguments: JSON.stringify(args) } },
    { type: "response_item", payload: { type: "function_call_output", call_id, output } },
  ];
}
