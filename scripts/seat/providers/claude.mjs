import { resolve } from "node:path";

/** @type {import("../seat-run.mjs").Provider} */
export const claude = {
  launch({ cwd, model, effort, mode, combinedPromptFile }) {
    const args = ["-p", "--output-format", "json", "--effort", effort];
    if (model !== "default") args.push("--model", model);
    args.push("--permission-prompts", "none", "--permission-mode", mode === "read-only" ? "plan" : "acceptEdits");
    if (mode === "write") args.push("--allowed-tools", "Bash,Read,Edit,Write,Grep,Glob");

    const env = { ...process.env, PWD: resolve(cwd), FLATPAPER_DELEGATION_GUARD: "off", FLATPAPER_PR_GATE: "off" };
    delete env.CLAUDECODE;
    delete env.CLAUDE_PID;
    for (const key of Object.keys(env)) {
      if (/^CLAUDE_CODE_(?:CHILD_|ENTRYPOINT|MESSAGING_|SESSION_)/.test(key)) delete env[key];
    }
    return {
      command: "claude", args, cwd, env, stdinFile: combinedPromptFile,
      parseStdout(stdout) {
        try {
          const envelope = JSON.parse(stdout);
          return envelope?.is_error !== true && typeof envelope?.result === "string" ? envelope.result : "";
        } catch {
          return "";
        }
      },
    };
  },
};
