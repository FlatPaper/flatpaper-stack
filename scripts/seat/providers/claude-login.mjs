import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inside } from "./wall.mjs";

// A refresh token works once. A renewal inside the wall would be thrown away and could sign the user out,
// so the walled process gets the access token only, and any renewal happens out here first.

const RENEW_WITHIN_MS = 10 * 60 * 1000;
const RENEW_ARGS = ["-p", "--safe-mode", "--tools", "", "--setting-sources", "user", "--strict-mcp-config",
  "--no-session-persistence", "--model", "haiku"];
const SIGN_IN = "run `claude` once and sign in";

/** @param {string} file @returns {{ accessToken?: string; expiresAt: number } | undefined} the claude.ai login in a credentials file */
function readLogin(file) {
  if (!existsSync(file)) return undefined;
  let login;
  // A parse error quotes the file, so it is not passed on.
  try { login = JSON.parse(readFileSync(file, "utf8"))?.claudeAiOauth; }
  catch { throw new Error(`cannot read the Claude login in ${file}; ${SIGN_IN}`); }
  if (!login) return undefined;
  return { accessToken: login.accessToken, expiresAt: Number(login.expiresAt) || 0 };
}

/** @param {NodeJS.ProcessEnv} env */
function outranksLogin(env) {
  return ["BEDROCK", "VERTEX", "FOUNDRY", "MANTLE", "ANTHROPIC_AWS"].some(name => /^(1|true|yes|on)$/i.test(env[`CLAUDE_CODE_USE_${name}`] ?? ""))
    || Boolean(env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_OAUTH_TOKEN || env.ANTHROPIC_PROFILE
      || (env.ANTHROPIC_FEDERATION_RULE_ID && env.ANTHROPIC_ORGANIZATION_ID));
}

/** Claude Code renews an expiring login when it starts. @param {NodeJS.ProcessEnv} env */
function renew(env) {
  const folder = mkdtempSync(join(tmpdir(), "flatpaper-login-"));
  try {
    spawnSync("claude", RENEW_ARGS, { cwd: folder, env: { ...env, PWD: folder }, input: "Reply OK.\n", stdio: ["pipe", "ignore", "ignore"], timeout: 120_000 });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

/** The cover over a file holds only inside an overlay. A host rename would lift it anywhere else. */
export function assertCoverable(files, overlays) {
  const copied = overlays.filter(path => existsSync(path)).map(path => realpathSync(path));
  for (const file of files) {
    if (!copied.some(folder => inside(realpathSync(file), folder))) throw new Error(`cannot hide ${file} from the seat because it links out of the folders the wall copies`);
  }
}

/** @param {string[]} folders Claude config folders @returns {string[]} their credentials files, which hold claude.ai and MCP logins */
export function loginFiles(folders) {
  return folders.map(folder => join(folder, ".credentials.json")).filter(file => existsSync(file));
}

/**
 * @param {string} folder the Claude config folder
 * @param {NodeJS.ProcessEnv} env
 * @returns {string | undefined} the access token to hand the seat, when it signs in with this folder's login
 */
export function accessToken(folder, env) {
  const file = join(folder, ".credentials.json");
  let login = readLogin(file);
  if (!login || outranksLogin(env)) return undefined;
  if (login.expiresAt <= Date.now() + RENEW_WITHIN_MS) {
    renew(env);
    login = readLogin(file);
  }
  if (login?.accessToken && login.expiresAt > Date.now()) return login.accessToken;
  // The seat may still sign in another way that only Claude can see, such as `apiKeyHelper`.
  console.error(`hint: the claude.ai login has expired and could not be renewed; if the seat cannot sign in, ${SIGN_IN}`);
  return undefined;
}
