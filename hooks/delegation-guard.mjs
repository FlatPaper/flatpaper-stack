#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { loadModelTable } from "../scripts/resolve-models.mjs";
import { EFFORTS } from "../scripts/stamp-models.mjs";
import { readHookEvent } from "./hook-event.mjs";
import { modeActive } from "./mode-scan.mjs";
import { LINE_LIMIT, shellAccess } from "./shell-files.mjs";

const EDIT_REASON = "Delegate this edit to a subagent on the step's role in the models file (trivial edits for cleanup)";
const LOOKUP_REASON = "Delegate this lookup to a read-only `how explorer` seat per references/spawning.md, or read a bounded range with limit";
const MEDIA = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".tif", ".tiff", ".avif", ".pdf"]);

function targetPath(cwd, path) {
  let existing = resolve(cwd, path);
  const missing = [];
  while (!existsSync(existing)) {
    missing.unshift(basename(existing));
    const parent = dirname(existing);
    if (parent === existing) throw new Error("No existing ancestor");
    existing = parent;
  }
  return join(realpathSync(existing), ...missing);
}

function productFile(path, { isCodex, scratchpad }) {
  if (path === "/dev" || path.startsWith("/dev/")) return false;
  path = targetPath(process.cwd(), path);
  if (path === "/dev" || path.startsWith("/dev/")) return false;
  let cwd = statSync(path, { throwIfNoEntry: false })?.isDirectory() ? path : dirname(path);
  while (!existsSync(cwd)) cwd = dirname(cwd);
  const git = (...args) => {
    const result = spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", timeout: 2000 });
    if (result.error || result.signal) throw result.error ?? new Error("Git interrupted");
    return result;
  };
  const tree = git("rev-parse", "--show-toplevel");
  if (tree.status !== 0) return false;
  const root = realpathSync(tree.stdout.trim());
  const local = relative(root, path);
  if (!local) return true;
  if (local === "todo.md" || local.split(sep)[0] === ".agent") return false;
  const scratch = [tmpdir(), scratchpad, !isCodex && process.env.CLAUDE_CODE_TMPDIR];
  if (scratch.some((dir) => {
    if (typeof dir !== "string" || !isAbsolute(dir)) return false;
    const temp = targetPath(root, dir);
    return temp.startsWith(root + sep) && (path === temp || path.startsWith(temp + sep));
  })) return false;
  const ignored = git("check-ignore", "--quiet", "--", path);
  if (ignored.status > 1) throw new Error("Git ignore check failed");
  return ignored.status === 1;
}

const GIT_OPTIONS_WITH_ARGUMENTS = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--attr-source", "--config-env"]);

function recursiveSearch(command) {
  const frames = [];
  let frame = { end: "", quote: "", word: "", search: "" };
  let recursiveLs = false;

  const finishWord = () => {
    const { word, search } = frame;
    frame.word = "";
    if (!search) {
      const name = basename(word);
      if (name === "grep" || name === "ls") frame.search = name;
      return false;
    }
    const options = /^-[a-zA-Z0-9]*/.exec(word)?.[0] ?? "";
    const recursive = options.includes("R") || word.startsWith("--rec");
    if (search === "ls") {
      recursiveLs ||= recursive;
      return false;
    }
    return recursive || options.includes("r") || word.startsWith("--deref")
      || word === "recurse" || word.endsWith("=recurse");
  };

  for (let index = 0; index < command.length; index++) {
    const char = command[index];
    const next = command[index + 1];
    if (frame.quote === "'") {
      if (char === "'") frame.quote = "";
      else frame.word += char;
    } else if (char === "\\" && next !== undefined && (!frame.quote || '$`"\\\n'.includes(next))) {
      if (next !== "\n") frame.word += next;
      index++;
    } else if (!frame.quote && char === frame.end) {
      if (finishWord()) return "recursive grep";
      frame = frames.pop();
    } else if (char === "`" || (char === "$" && next === "(")) {
      frame.word += "$";
      frames.push(frame);
      frame = { end: char === "`" ? "`" : ")", quote: "", word: "", search: "" };
      if (char === "$") index++;
    } else if (frame.quote) {
      if (char === frame.quote) frame.quote = "";
      else frame.word += char;
    } else if (char === "'" || char === '"') {
      frame.quote = char;
    } else if (/\s/.test(char) || "|&;()<>".includes(char)) {
      if (finishWord()) return "recursive grep";
      if ("|&;()\n".includes(char)) frame.search = "";
      if (char === "(") {
        frames.push(frame);
        frame = { end: ")", quote: "", word: "", search: "" };
      }
    } else {
      frame.word += char;
    }
  }
  if (finishWord()) return "recursive grep";
  if (recursiveLs) return "recursive ls";
}

function broadSearch(command) {
  let gitGrep = false;
  let gitFileList = false;
  let grep = false;
  const words = [];
  for (const token of command.split(/[\s;|&()<>`$]+/)) {
    const word = token.replace(/['"\\]/g, "");
    if (word || token === '""' || token === "''") words.push(word);
  }
  for (const [index, word] of words.entries()) {
    const name = basename(word);
    if (name === "find" || name === "rg" || name === "fd") return name;
    if (name === "git" && !gitGrep) {
      for (let next = index + 1; next < words.length; next++) {
        const option = words[next];
        if (GIT_OPTIONS_WITH_ARGUMENTS.has(option)) next++;
        else if (!option.startsWith("-")) {
          gitGrep = option === "grep";
          if (option === "ls-files" || option === "ls-tree") gitFileList = true;
          break;
        }
      }
    }
    if (name === "grep") grep = true;
  }
  if (gitGrep || (gitFileList && grep)) return "git grep";
  return recursiveSearch(command);
}

function agentDenyReason({ prompt, model, effort }, table, isCodex) {
  const override = /^Model override: \S/m.test(prompt);
  const role = /^Role: (.+)$/m.exec(prompt)?.[1].trim();
  if (!role && !override) return "Add Role: <role> using a role from the table, or Model override: <reason> when the user named the model, the task needs Claude-only tools, or references/spawning.md sends the spawn to a fallback";
  const key = role && (table.has(role) ? role : [...table.keys()].find((key) => key.split(",").some((name) => name.trim() === role)));
  if (role && !key) return `Unknown role ${role}. Use a role from the table: ${[...table.keys()].join(", ")}`;

  const refs = table.get(key)?.line?.refs ?? [];
  const rank = EFFORTS.indexOf(effort);
  if (override) {
    if (rank < 0) return "Pass an effort with Model override: <reason>";
    if (refs.length === 0) return;
    const floor = Math.min(...refs.map((ref) => EFFORTS.indexOf(ref.effort)));
    if (rank < floor) return `Role ${key} expects effort ${EFFORTS[floor]} or above`;
    return;
  }

  const provider = isCodex ? "codex" : "claude";
  const agentRefs = refs.filter((ref) => ref.provider === provider || ref.provider === "parent");
  if (agentRefs.length === 0) {
    const own = isCodex ? "Codex" : "Claude";
    const other = isCodex ? "Claude" : "Codex";
    const seat = refs.some((ref) => ref.provider === other.toLowerCase()) ? `a ${other}`
      : refs.some((ref) => ref.provider === "gemini") && "an Antigravity";
    const route = seat
      ? `runs as ${seat} seat per references/spawning.md`
      : `has no ${own} or parent model in the resolved table`;
    return `Role ${key} ${route}. Add Model override: <reason> when the user named the model, the task needs Claude-only tools or references/spawning.md sends the spawn to a fallback`;
  }

  const inheritsModel = (ref) => ref.provider === "parent" || (isCodex && ["default", "matched"].includes(ref.model));
  const matches = agentRefs.some((ref) => rank >= EFFORTS.indexOf(ref.effort) && (inheritsModel(ref)
    ? model == null
    : model === ref.model || (!isCodex && typeof model === "string" && model.startsWith("claude-") && model.includes(ref.model))));
  if (matches) return;
  const expected = agentRefs.map((ref) => {
    const model = inheritsModel(ref) ? "the parent model (omit model)" : `model ${ref.model}`;
    return `${model} with effort ${ref.effort} or above`;
  });
  return `Role ${key} expects ${expected.join(" or ")}`;
}

function largeRead(path, limit, maxLines = LINE_LIMIT) {
  if (limit != null || MEDIA.has(extname(path).toLowerCase())) return false;
  if (!statSync(path).isFile()) return false;
  const fd = openSync(path, "r");
  try {
    const bytes = Buffer.alloc(16 * 1024);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let lines = 0;
    let atStart = true;
    let count;
    while ((count = readSync(fd, bytes)) > 0) {
      const chunk = bytes.subarray(0, count);
      for (let i = 0; i < count; i++) {
        if (chunk[i] === 0) return false;
        if (atStart && ++lines > maxLines) {
          decoder.decode(chunk.subarray(0, i));
          return true;
        }
        atStart = chunk[i] === 0x0a;
      }
      decoder.decode(chunk, { stream: true });
    }
    decoder.decode();
    return false;
  } catch (error) {
    if (error.code !== "ERR_ENCODING_INVALID_ENCODED_DATA") throw error;
    return false;
  } finally {
    closeSync(fd);
  }
}

function shellDenyReason(command, event) {
  if (typeof command !== "string") return;
  const { cwd, isCodex } = event;
  const match = broadSearch(command);
  if (match) {
    const oneFile = isCodex ? "To search one file, pass its path to grep" : "To search one file, use the Grep tool with that file's path";
    const guidance = match === "recursive grep" || match === "recursive ls"
      ? `The recursive flag is one of the matched command's own arguments. ${oneFile}`
      : `The guard matches words anywhere in the command. If the word is in a commit message or PR body, write the text to a file and pass it with \`git commit -F <file>\` or \`--body-file <file>\`. ${isCodex ? "Use `apply_patch` to write to a temporary path. " : ""}${oneFile}. If two commands in one line tripped this, run them as separate ${isCodex ? "shell" : "Bash"} calls`;
    return `Matched ${match}. ${LOOKUP_REASON}. ${guidance}`;
  }
  const { writes, unboundedReads, unknownTarget } = shellAccess(command, cwd, isCodex);
  if (unknownTarget) return `${EDIT_REASON}. The guard could not determine a write target or working directory. Use literal paths. Delegate patches when the file targets are unknown`;
  if (writes.some((path) => productFile(path, event))) return EDIT_REASON;
  if (unboundedReads.some(({ path, lineLimit }) => existsSync(path) && largeRead(path, undefined, lineLimit))) {
    return `${LOOKUP_REASON}. Pass a bounded range of at most ${LINE_LIMIT} lines to sed, head, or tail`;
  }
}

function main() {
  const event = readHookEvent();
  const { action, cwd, delegate, isCodex } = event;
  if (!action || delegate || process.env.FLATPAPER_DELEGATION_GUARD === "off" || !modeActive(event)) return;
  let reason;
  if (action.kind === "edit") {
    if (action.unknownTarget) reason = `${EDIT_REASON}. The patch has no recognized file paths`;
    else if (action.paths.some((path) => typeof path === "string" && productFile(resolve(cwd, path), event))) reason = EDIT_REASON;
  } else if (action.kind === "shell") {
    reason = shellDenyReason(action.command, event);
  } else if (action.kind === "read") {
    if (largeRead(targetPath(cwd, action.path), action.limit)) reason = LOOKUP_REASON;
  } else if (action.kind === "grep") {
    if (action.path == null || statSync(targetPath(cwd, action.path)).isDirectory()) reason = LOOKUP_REASON;
  } else if (action.kind === "spawn") {
    const { table } = loadModelTable({ cwd, home: homedir(), outsideClaude: isCodex });
    reason = agentDenyReason(action, table, isCodex);
  }
  if (reason) console.log(JSON.stringify({ hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: `${reason}. Only a human can turn the guard off, by starting ${isCodex ? "Codex" : "Claude Code"} with FLATPAPER_DELEGATION_GUARD=off${isCodex ? "" : " or setting it in the settings env"}.`,
  } }));
}

try {
  main();
} catch {}
