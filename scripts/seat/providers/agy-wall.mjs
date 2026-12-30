import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// agy runs hooks outside its own sandbox, so the whole process runs inside bubblewrap.

/** @typedef {{ workspace: string; mode: import("../seat-run.mjs").Mode; promptFolder?: string }} Room */

const SOCKET_FOLDERS = ["/run", "/tmp", "/mnt/wsl", "/mnt/wslg"];

/** @param {string} path @param {string} folder */
const inside = (path, folder) => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

/** @param {string[]} paths */
const existing = paths => paths.filter(path => existsSync(path)).map(path => realpathSync(path));

/** @param {string} workspace */
function gitPaths(workspace) {
  const { stdout } = spawnSync("git", ["-C", workspace, "rev-parse", "--git-dir", "--git-common-dir"], { encoding: "utf8" });
  return existing([".git", ...(stdout ?? "").split("\n").filter(Boolean)].map(path => resolve(workspace, path)));
}

/** A read-only mount does not stop a connection to a socket. */
function knownSocketPaths() {
  let table;
  try { table = readFileSync("/proc/net/unix", "utf8"); }
  catch { return []; }
  return existing([...table.matchAll(/^(?:\S+ +){7}(\/.*)$/gm)].map(([, path]) => path));
}

/** @param {Room} room @returns {string[]} the bwrap arguments that come before the command */
export function wallArgs({ workspace, mode, promptFolder }) {
  const [gemini = join(homedir(), ".gemini")] = existing([join(homedir(), ".gemini")]);
  if (mode === "write" && (inside(gemini, workspace) || inside(workspace, gemini))) {
    throw new Error(`an Antigravity seat cannot write to a workspace that overlaps ${gemini}: ${workspace}`);
  }
  const readOnly = path => ["--ro-bind", path, path];
  const mounts = [
    readOnly("/"),
    ...(promptFolder && !inside(promptFolder, workspace) ? [readOnly(promptFolder)] : []),
    ["--dev", "/dev"],
    ["--proc", "/proc"],
    ...existing(SOCKET_FOLDERS).map(path => ["--tmpfs", path]),
    ...existing(["/etc/resolv.conf"]).map(readOnly),
    ...existing([join(gemini, "antigravity-cli"), join(homedir(), ".cache")]).map(path => ["--overlay-src", path, "--tmp-overlay", path]),
    [mode === "write" ? "--bind" : "--ro-bind", workspace, workspace],
    ...gitPaths(workspace).map(readOnly),
    ...knownSocketPaths().map(path => ["--ro-bind", "/dev/null", path]),
  ];
  // Parents mount before children. For the same path, the later entry wins.
  mounts.sort((a, b) => a.at(-1).length - b.at(-1).length);
  return [
    "--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup-try",
    "--new-session", "--die-with-parent", ...mounts.flat(), "--setenv", "TMPDIR", "/tmp", "--chdir", workspace,
  ];
}

/** @param {NodeJS.ProcessEnv} env @param {Room} [room] @returns {string | undefined} why agy cannot run inside the wall */
export function wallProblem(env, room = { workspace: dirname(realpathSync(fileURLToPath(import.meta.url))), mode: "read-only" }) {
  const { status, error, stderr } = spawnSync("bwrap", [...wallArgs(room), "/bin/sh", "-c", "command -v agy"], { env, encoding: "utf8" });
  if (status === 0) return undefined;
  const reason = error?.code === "ENOENT" ? "bwrap is not on PATH"
    : error?.message ?? (stderr.trim() || "agy is not on PATH inside bubblewrap, which hides /tmp and /run");
  return `needs the Antigravity CLI (agy) inside bubblewrap 0.11 or later, on Linux only: ${reason}`;
}
