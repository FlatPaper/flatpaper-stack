import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { accessToken, assertCoverable, loginFiles, readProfiles } from "./claude-login.mjs";
import { wallArgs, wallProblem } from "./wall.mjs";

const PREAMBLE = "`.git` is read-only, so leave your changes uncommitted.";

/**
 * Claude's own sandbox needs socat, so on Linux a writing seat runs inside bubblewrap instead.
 * @param {import("../seat-run.mjs").Launch} launch
 * @param {import("../seat-run.mjs").Prepared} req
 * @returns {import("../seat-run.mjs").Launch}
 */
function walled(launch, { cwd, mode, promptFile, combinedPromptFile }) {
  const room = { workspace: realpathSync(cwd), mode, promptFolder: realpathSync(dirname(promptFile)) };
  const home = join(homedir(), ".claude");
  const config = resolve(room.workspace, launch.env.CLAUDE_CONFIG_DIR || home);
  mkdirSync(config, { recursive: true });
  const folders = [...new Set([config, home])];
  const moved = launch.env.ANTHROPIC_CONFIG_DIR;
  const anthropic = [...new Set([...(moved ? [resolve(room.workspace, moved)] : []), join(homedir(), ".config", "anthropic")])];
  const profile = readProfiles(anthropic, launch.env);
  // `credentials` gets its own copy because it may link out of the config folder.
  const overlays = [...folders, join(homedir(), ".cache"), ...anthropic.flatMap(folder => [folder, join(folder, "credentials")])];
  const hidden = [...loginFiles(folders), ...profile.refreshFiles];
  const tenant = {
    seat: "a Claude seat that may write", cli: "Claude CLI (claude)", command: "claude",
    overlays, guarded: [...folders, ...anthropic], hidden,
  };
  const env = { ...launch.env, PWD: room.workspace };
  delete env.CLAUDE_CODE_OAUTH_REFRESH_TOKEN;
  const problem = wallProblem(env, tenant, room);
  if (problem) throw new Error(`${tenant.seat} ${problem}`);
  assertCoverable(hidden, overlays);
  const token = accessToken(config, launch.env, profile);
  if (token) env.CLAUDE_CODE_OAUTH_TOKEN = token;
  writeFileSync(combinedPromptFile, `${PREAMBLE}\n\n${readFileSync(combinedPromptFile, "utf8")}`);
  const args = [launch.command, ...launch.args];
  return {
    ...launch, command: "bwrap", env,
    // Rebuilt for the retry: bubblewrap cannot start if a socket it must cover is gone.
    get args() { return [...wallArgs(tenant, room), ...args]; },
  };
}

/** @type {import("../seat-run.mjs").Provider} */
export const claude = {
  launch(req) {
    const { cwd, model, effort, mode, combinedPromptFile } = req;
    const wall = mode === "write" && process.platform === "linux";
    const args = ["-p", "--output-format", "json", "--effort", effort, "--no-session-persistence"];
    if (model !== "default") args.push("--model", model);
    args.push("--permission-prompts", "none", "--permission-mode", mode === "read-only" ? "plan" : "acceptEdits");
    if (mode === "read-only") {
      args.push("--disallowed-tools", "Edit,Write,NotebookEdit");
    } else {
      args.push("--allowed-tools", "Bash,Read,Grep,Glob", "--settings",
        JSON.stringify({
          ...(!wall && { sandbox: { enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false } }),
          permissions: { blockWritesOutsideWorkingDirectories: true },
        }));
    }

    const env = { ...process.env, PWD: resolve(cwd), FLATPAPER_DELEGATION_GUARD: "off", FLATPAPER_PR_GATE: "off" };
    for (const key of ["CLAUDECODE", "CLAUDE_PID", "CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS", "CLAUDE_CODE_EXECPATH",
      "CLAUDE_PLUGIN_DATA", "CLAUDE_PLUGIN_ROOT"]) delete env[key];
    for (const key of Object.keys(env)) {
      if (/^CLAUDE_CODE_(?:CHILD_|ENTRYPOINT|MESSAGING_|SESSION_)/.test(key)) delete env[key];
    }
    /** @type {import("../seat-run.mjs").Launch} */
    const launch = {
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
    return wall ? walled(launch, req) : launch;
  },
};
