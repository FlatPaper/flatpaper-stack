import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export function readHookEvent() {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const tool = input.tool_input ?? {};
  const isCodex = typeof input.turn_id === "string";
  const name = input.tool_name?.endsWith("spawn_agent") ? "spawn_agent" : input.tool_name;
  let action;
  switch (name) {
    case "Bash":
      action = { kind: "shell", command: tool.command ?? tool.cmd };
      break;
    case "write_stdin":
      if (isCodex && typeof tool.chars === "string") action = { kind: "shell", command: tool.chars.replace(/\r\n?/g, "\n") };
      break;
    case "Edit":
    case "Write":
    case "NotebookEdit":
      action = { kind: "edit", paths: [tool.file_path ?? tool.notebook_path] };
      break;
    case "apply_patch": {
      const patch = tool.command ?? "";
      const paths = [...patch.matchAll(/^[ \t]*\*\*\* (?:Add File|Delete File|Update File|Move to): (.+)$/gm)].map((match) => match[1]);
      action = { kind: "edit", paths, unknownTarget: patch.length > 0 && paths.length === 0 };
      break;
    }
    case "Read":
      action = { kind: "read", path: tool.file_path, limit: tool.limit };
      break;
    case "Grep":
      action = { kind: "grep", path: tool.path };
      break;
    case "Agent":
      if (tool.subagent_type === "flatpaper-stack:flatpaper-agent") {
        action = { kind: "spawn", prompt: tool.prompt, model: tool.model, effort: tool.effort };
      }
      break;
    case "spawn_agent": {
      const prompt = tool.message ?? tool.items?.map(({ text }) => text).join("\n") ?? "";
      action = { kind: "spawn", prompt, model: tool.model, effort: tool.reasoning_effort };
      break;
    }
  }
  const cwd = typeof tool.workdir === "string" ? resolve(input.cwd, tool.workdir) : input.cwd;
  return {
    isCodex, action, cwd, sessionCwd: input.cwd, delegate: input.agent_id != null,
    session_id: input.session_id, transcript_path: input.transcript_path, scratchpad: input.scratchpad_path,
  };
}
