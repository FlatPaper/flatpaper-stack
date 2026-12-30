import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// A CLI's own sandbox does not cover everything it starts, so the whole process runs inside bubblewrap.

/** @typedef {{ workspace: string; mode: import("../seat-run.mjs").Mode; promptFolder?: string }} Room */

/**
 * What one CLI needs from the wall.
 * @typedef {object} Tenant
 * @property {string} seat how errors name the seat
 * @property {string} cli how errors name the CLI
 * @property {string} command what the probe looks for on PATH
 * @property {string[]} overlays folders the CLI may write to, in a copy that is thrown away
 * @property {string[]} guarded folders a write workspace must not overlap
 * @property {string[]} [hidden] files that read as empty
 */

const SOCKET_FOLDERS = ["/run", "/tmp", "/mnt/wsl", "/mnt/wslg"];

/** @param {string} path @param {string} folder */
export const inside = (path, folder) => path === folder || path.startsWith(folder.endsWith(sep) ? folder : folder + sep);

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

/** @param {Tenant} tenant @param {Room} room @returns {string[]} the bwrap arguments that come before the command */
export function wallArgs({ seat, overlays, guarded, hidden = [] }, { workspace, mode, promptFolder }) {
  for (const path of guarded) {
    const [folder = path] = existing([path]);
    if (mode === "write" && (inside(folder, workspace) || inside(workspace, folder))) {
      throw new Error(`${seat} cannot write to a workspace that overlaps ${folder}: ${workspace}`);
    }
  }
  const readOnly = path => ["--ro-bind", path, path];
  const mounts = [
    readOnly("/"),
    ...(promptFolder && !inside(promptFolder, workspace) ? [readOnly(promptFolder)] : []),
    ["--dev", "/dev"],
    ["--proc", "/proc"],
    ...existing(SOCKET_FOLDERS).map(path => ["--tmpfs", path]),
    ...existing(["/etc/resolv.conf"]).map(readOnly),
    ...[...new Set(existing(overlays))].map(path => ["--overlay-src", path, "--tmp-overlay", path]),
    [mode === "write" ? "--bind" : "--ro-bind", workspace, workspace],
    ...gitPaths(workspace).map(readOnly),
    ...knownSocketPaths().map(path => ["--ro-bind", "/dev/null", path]),
    // A read-only bind of a device cannot be opened, and a CLI expects to read its own files.
    ...existing(hidden).map(path => ["--dev-bind", "/dev/null", path]),
  ];
  // Parents mount before children. For the same path, the later entry wins.
  mounts.sort((a, b) => a.at(-1).length - b.at(-1).length);
  return [
    "--unshare-user", "--unshare-pid", "--unshare-ipc", "--unshare-uts", "--unshare-cgroup-try",
    "--new-session", "--die-with-parent", ...mounts.flat(), "--setenv", "TMPDIR", "/tmp", "--chdir", workspace,
  ];
}

/** @param {NodeJS.ProcessEnv} env @param {Tenant} tenant @param {Room} [room] @returns {string | undefined} why the CLI cannot run inside the wall */
export function wallProblem(env, tenant, room = { workspace: dirname(realpathSync(fileURLToPath(import.meta.url))), mode: "read-only" }) {
  const { command, cli } = tenant;
  const { status, error, stderr } = spawnSync("bwrap", [...wallArgs(tenant, room), "/bin/sh", "-c", `command -v ${command}`], { env, encoding: "utf8" });
  if (status === 0) return undefined;
  const reason = error?.code === "ENOENT" ? "bwrap is not on PATH"
    : error?.message ?? (stderr.trim() || `${command} is not on PATH inside bubblewrap, which hides /tmp and /run`);
  return `needs the ${cli} inside bubblewrap 0.11 or later, on Linux only: ${reason}`;
}
