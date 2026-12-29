import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { FILE_READERS, shellFileAccess, shellPath, shellSteps } from "./shell-files.mjs";

const installedRoot = process.env.CLAUDE_PLUGIN_ROOT && resolve(process.env.CLAUDE_PLUGIN_ROOT);
const hookRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const skillPath = /\/skills\/([a-z][a-z-]*)\/SKILL\.md$/;
const cacheRoots = [process.env.CODEX_HOME || join(homedir(), ".codex"), process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude")]
  .map((home) => join(home, "plugins", "cache"));

function installedSkill(path, cwd, pluginRoot) {
  const full = shellPath(cwd, path);
  const match = skillPath.exec(full ?? "");
  if (!match) return;
  const root = dirname(dirname(dirname(full)));
  if ((installedRoot ? root === installedRoot : root === pluginRoot || root === hookRoot) || cacheRoots.some((cache) => {
    const rel = relative(cache, root);
    if (isAbsolute(rel)) return false;
    const [market, plugin, version, extra] = rel.split(sep);
    return market && market !== ".." && plugin === "flatpaper-stack" && version && !extra;
  })) return match[1];
}

export function codexSkills(entry, scan, cwd) {
  if (entry?.type !== "response_item") return [];
  const item = entry.payload;
  if (item?.type === "message" && ["user", "developer"].includes(item.role) && Array.isArray(item.content)) {
    return item.content.flatMap(({ type, text }) => {
      if (type !== "input_text" || typeof text !== "string") return [];
      if (!installedRoot) {
        const root = /^Flatpaper-stack plugin root: ([^\r\n]+)\r?$/m.exec(text)?.[1];
        if (root && isAbsolute(root)) scan.pluginRoot = resolve(root);
      }
      if (item.role !== "user") return [];
      if (!text.trimEnd().endsWith("</skill>")) return [];
      const skill = /^<skill>\s*<name>flatpaper-stack:([a-z][a-z-]*)<\/name>\s*<path>([^<]+)<\/path>/.exec(text);
      return skill && installedSkill(skill[2], cwd, scan.pluginRoot) === skill[1] ? [skill[1]] : [];
    });
  }
  if (item?.type === "function_call" && ["exec_command", "shell_command", "shell"].includes(item.name)) {
    let args;
    try { args = JSON.parse(item.arguments); } catch { return []; }
    let cmd = args?.cmd ?? args?.command;
    if (Array.isArray(cmd) && cmd.every((word) => typeof word === "string")) {
      cmd = cmd.map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(" ");
    }
    if (typeof cmd !== "string") return [];
    const workdir = typeof args.workdir === "string" ? shellPath(cwd, args.workdir) : cwd;
    if (!workdir) return [];
    const names = new Set();
    for (const step of shellSteps(cmd, workdir)) {
      if (!step.cwd || !FILE_READERS.has(step.name)) continue;
      for (const path of shellFileAccess(step, step.cwd).reads) {
        const name = installedSkill(path, step.cwd, scan.pluginRoot);
        if (name) names.add(name);
      }
    }
    if (names.size) scan.pending.set(item.call_id, [...names]);
  } else if (item?.type === "function_call_output" && scan.pending.has(item.call_id)) {
    const names = scan.pending.get(item.call_id);
    scan.pending.delete(item.call_id);
    if (typeof item.output === "string" && /^(?:Process exited with code|Exit code:) 0\r?$/m.test(item.output.split(/^(?:Output|Final output):/m, 1)[0])) return names;
  }
  return [];
}
