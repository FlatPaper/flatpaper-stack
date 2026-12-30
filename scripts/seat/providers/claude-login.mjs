import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { inside } from "./wall.mjs";

// A refresh token works once. A renewal inside the wall would be thrown away and could sign the user out,
// so the walled process gets the access token only, and any renewal happens out here first.

const RENEW_WITHIN_MS = 10 * 60 * 1000;
const RENEW_ARGS = ["-p", "--safe-mode", "--tools", "", "--setting-sources", "user", "--strict-mcp-config",
  "--no-session-persistence", "--model", "haiku"];
const SIGN_IN = "run `claude` once and sign in";

/** @param {string} file @returns {{ accessToken?: string; expiresAt: number } | undefined} */
function readLogin(file) {
  if (!existsSync(file)) return undefined;
  let login;
  // A parse error quotes the file, so it is not passed on.
  try { login = JSON.parse(readFileSync(file, "utf8"))?.claudeAiOauth; }
  catch { throw new Error(`cannot read the Claude login in ${file}; ${SIGN_IN}`); }
  if (!login) return undefined;
  return { accessToken: login.accessToken, expiresAt: Number(login.expiresAt) || 0 };
}

/** @param {string} file @returns {any} */
function readJson(file) {
  try { return JSON.parse(readFileSync(file, "utf8")); }
  catch { return undefined; }
}

/** A credentials file that cannot be read may still hold one. @param {string} file */
function holdsRefreshToken(file) {
  if (!existsSync(file)) return false;
  const credentials = readJson(file);
  return credentials === undefined || Boolean(credentials?.refresh_token);
}

/** @param {string} folder */
const jsonFiles = folder => existsSync(folder) ? readdirSync(folder).filter(name => name.endsWith(".json")).map(name => join(folder, name)) : [];

/** @param {string} root an Anthropic config folder @param {any} config a profile in it */
const namedCredentials = (root, config) => config?.authentication?.credentials_path && resolve(root, config.authentication.credentials_path);

/**
 * Console sign-in and Workload Identity Federation keep their logins in profiles.
 * @param {string[]} folders Anthropic config folders, the one in use first
 * @param {NodeJS.ProcessEnv} env
 */
export function readProfiles(folders, env) {
  const [folder] = folders;
  const activeFile = join(folder, "active_config");
  const name = env.ANTHROPIC_PROFILE || (existsSync(activeFile) && readFileSync(activeFile, "utf8").trim()) || "default";
  const config = readJson(join(folder, "configs", `${name}.json`));
  const files = folders.flatMap(root => [
    ...jsonFiles(join(root, "credentials")),
    ...jsonFiles(join(root, "configs")).map(file => namedCredentials(root, readJson(file))).filter(Boolean),
  ]);
  return {
    name,
    federation: config?.authentication?.type === "oidc_federation",
    renewable: Boolean(config) && holdsRefreshToken(namedCredentials(folder, config) || join(folder, "credentials", `${name}.json`)),
    refreshFiles: [...new Set(files.filter(holdsRefreshToken))],
  };
}

/** @param {NodeJS.ProcessEnv} env */
function outranksProfiles(env) {
  return ["BEDROCK", "VERTEX", "FOUNDRY", "MANTLE", "ANTHROPIC_AWS", "ANTHROPIC_GOOGLE_CLOUD"].some(name => /^(1|true|yes|on)$/i.test(env[`CLAUDE_CODE_USE_${name}`] ?? ""))
    || Boolean(env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY || env.CLAUDE_CODE_OAUTH_TOKEN);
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

/**
 * The cover over a file holds only inside an overlay. A host rename would lift it anywhere else.
 * @param {string[]} files what the wall hides
 * @param {string[]} overlays the folders it copies
 */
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

/** @param {string} file @param {NodeJS.ProcessEnv} env @param {boolean} hintIfExpired @returns {string | undefined} */
function loginToken(file, env, hintIfExpired) {
  let login = readLogin(file);
  if (!login) return undefined;
  if (login.expiresAt <= Date.now() + RENEW_WITHIN_MS) {
    renew(env);
    login = readLogin(file);
  }
  if (login?.accessToken && login.expiresAt > Date.now()) return login.accessToken;
  // The seat may still sign in another way that only Claude can see, such as `apiKeyHelper`.
  if (hintIfExpired) console.error(`hint: the claude.ai login has expired and could not be renewed; if the seat cannot sign in, ${SIGN_IN}`);
  return undefined;
}

/**
 * @param {string} folder the Claude config folder
 * @param {NodeJS.ProcessEnv} env
 * @param {ReturnType<typeof readProfiles>} profile
 * @returns {string | undefined} the access token to hand the seat, when it signs in with this folder's login
 */
export function accessToken(folder, env, profile) {
  if (outranksProfiles(env)) return undefined;
  const named = Boolean(env.ANTHROPIC_PROFILE);
  const federated = Boolean(env.ANTHROPIC_FEDERATION_RULE_ID && env.ANTHROPIC_ORGANIZATION_ID);
  const token = named || federated || profile.federation ? undefined : loginToken(join(folder, ".credentials.json"), env, !profile.renewable);
  if (!token && profile.renewable && (named || !federated)) {
    if (named) throw new Error(`a Claude seat that may write cannot sign in with the Anthropic profile "${profile.name}", because a renewal inside the wall would be lost and could sign you out; set ANTHROPIC_API_KEY, or unset ANTHROPIC_PROFILE and run \`claude auth login\``);
    // As above, `apiKeyHelper`, a saved API key, or settings may still sign the seat in.
    console.error(`hint: the login of the Anthropic profile "${profile.name}" is hidden from the seat; if the seat cannot sign in, set ANTHROPIC_API_KEY or run \`claude auth login\``);
  }
  return token;
}
