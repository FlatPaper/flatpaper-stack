/** @type {import("../seat-run.mjs").Provider} */
export const codex = {
  launch({ cwd, model, effort, mode, combinedPromptFile }) {
    const answerFile = combinedPromptFile.replace(/\.prompt\.md$/, ".answer.md");
    const sandbox = mode === "read-only" ? "read-only" : "workspace-write";
    const args = ["exec", "-c", 'approval_policy="never"', "-C", cwd, "--skip-git-repo-check", "-s", sandbox, "--effort", effort];
    if (model !== "default") args.push("-m", model);
    args.push("-o", answerFile, "-");
    const env = { ...process.env, FLATPAPER_DELEGATION_GUARD: "off", FLATPAPER_PR_GATE: "off" };
    return { command: "codex", args, env, stdinFile: combinedPromptFile, answerFile };
  },
};
