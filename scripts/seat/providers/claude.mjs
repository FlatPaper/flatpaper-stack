import { resolve } from "node:path";

/** @type {import("../seat-run.mjs").Provider} */
export const claude = {
  launch({ cwd, model, effort, mode, combinedPromptFile }) {
    const args = ["-p", "--output-format", "json", "--effort", effort, "--no-session-persistence"];
    if (model !== "default") args.push("--model", model);
    args.push("--permission-prompts", "none", "--permission-mode", mode === "read-only" ? "plan" : "acceptEdits");
    if (mode === "read-only") {
      args.push("--disallowed-tools", "Edit,Write,NotebookEdit");
    } else {
      args.push("--allowed-tools", "Bash,Read,Grep,Glob", "--settings",
        JSON.stringify({
          sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false },
          permissions: { blockWritesOutsideWorkingDirectories: true },
        }));
    }

    const env = { ...process.env, PWD: resolve(cwd), FLATPAPER_DELEGATION_GUARD: "off", FLATPAPER_PR_GATE: "off" };
    for (const key of ["CLAUDECODE", "CLAUDE_PID", "CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS", "CLAUDE_CODE_EXECPATH",
      "CLAUDE_PLUGIN_DATA", "CLAUDE_PLUGIN_ROOT"]) delete env[key];
    for (const key of Object.keys(env)) {
      if (/^CLAUDE_CODE_(?:CHILD_|ENTRYPOINT|MESSAGING_|SESSION_)/.test(key)) delete env[key];
    }
    return {
      command: "claude", args, cwd, env, stdinFile: combinedPromptFile,
      parseStdout(stdout) {
        let envelope;
        try {
          envelope = JSON.parse(stdout);
        } catch {
          return null;
        }
        if (envelope?.is_error === true) {
          const detail = [envelope.subtype, envelope.result].filter((field) => typeof field === "string" && field.trim());
          throw new Error(["Claude returned an error", ...detail].join("\n"));
        }
        return envelope?.is_error === false && typeof envelope.result === "string" ? envelope.result : null;
      },
    };
  },
};
