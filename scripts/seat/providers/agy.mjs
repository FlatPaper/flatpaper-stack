import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { wallArgs, wallProblem } from "./wall.mjs";

/** @returns {import("./wall.mjs").Tenant} */
export function agyTenant() {
  const gemini = join(homedir(), ".gemini");
  return {
    seat: "an Antigravity seat", cli: "Antigravity CLI (agy)", command: "agy",
    overlays: [join(gemini, "antigravity-cli"), join(homedir(), ".cache")], guarded: [gemini],
  };
}

// Never add a command allow rule: it also approves BypassSandbox commands.
const PERMISSIONS = {
  "read-only": { allow: ["read_file(*)"], deny: ["write_file(*)"] },
  write: undefined,
};

const PREAMBLE = {
  "read-only": "Never bypass the sandbox. If it blocks something, report what was blocked.",
  write: "Never bypass the sandbox. If it blocks something, report what was blocked. `.git` is read-only, so leave your changes uncommitted.",
};

/** @type {import("../seat-run.mjs").Provider} */
export const agy = {
  launch({ cwd, model, effort, mode, promptFile, combinedPromptFile }) {
    const room = { workspace: realpathSync(cwd), mode, promptFolder: realpathSync(dirname(promptFile)) };
    const env = { ...process.env, FLATPAPER_DELEGATION_GUARD: "off", FLATPAPER_PR_GATE: "off" };
    const tenant = agyTenant();
    const problem = wallProblem(env, tenant, room);
    if (problem) throw new Error(`${tenant.seat} ${problem}`);
    writeFileSync(combinedPromptFile, `${PREAMBLE[mode]}\n\n${readFileSync(combinedPromptFile, "utf8")}`);

    const args = ["agy", "--no-server", "--output-format", "json", "--effort", effort];
    if (model !== "default") args.push("--model", model);
    args.push("--mode", "accept-edits", "--sandbox", "--settings",
      JSON.stringify({ toolPermission: "proceed-in-sandbox", permissions: PERMISSIONS[mode] }));

    return {
      command: "bwrap",
      // Rebuilt for the retry: bubblewrap cannot start if a socket it must cover is gone.
      get args() { return [...wallArgs(tenant, room), ...args]; },
      env, stdinFile: combinedPromptFile,
      parseStdout(stdout) {
        let envelope;
        try {
          envelope = JSON.parse(stdout);
        } catch {
          return null;
        }
        if (envelope?.status === "ERROR") {
          throw new Error(["Antigravity returned an error", envelope.error].filter(Boolean).join("\n"));
        }
        if (envelope?.status !== "SUCCESS" || typeof envelope.response !== "string") return null;
        if (envelope.denied_actions?.length) {
          const denied = envelope.denied_actions.map(({ action, display_name }) => `${display_name} (${action})`);
          const partial = envelope.response.trim() && `Partial response:\n${envelope.response.trimEnd()}`;
          throw new Error([`Antigravity was cut short because it was denied: ${denied.join(", ")}`, partial].filter(Boolean).join("\n"));
        }
        return envelope.response;
      },
    };
  },
};
