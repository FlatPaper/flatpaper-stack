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

export function skillRead(name, exitCode = 0, { cmd = `cat '${cachePlugin}/skills/${name}/SKILL.md'`, workdir } = {}) {
  const call_id = `read-${name}`;
  return [
    { type: "response_item", payload: { type: "function_call", name: "exec_command", call_id,
      arguments: JSON.stringify({ cmd, workdir }) } },
    { type: "response_item", payload: { type: "function_call_output", call_id,
      output: `Chunk ID: fixture\nWall time: 0.01 seconds\nProcess exited with code ${exitCode}\nFinal output:\n# Skill instructions` } },
  ];
}
