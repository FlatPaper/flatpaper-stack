import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

export function runPort(scenario: Record<string, unknown> = {}, args: string[] = [], program?: string) {
  const directory = mkdtempSync(join(tmpdir(), "watch-pr-no-ci-"));
  try {
    writeFileSync(join(directory, "fixture.json"), JSON.stringify(scenario));
    writeFileSync(join(directory, "gh"), String.raw`#!${process.execPath}
const s = await Bun.file(import.meta.dir + '/fixture.json').json();
const args = process.argv.slice(2);
const fail = (message) => { console.error(message); process.exit(1); };
const prView = args[0] === 'pr' && args[1] === 'view';
let head = s.facts?.headRefOid ?? 'head';
if (s.heads) {
  const counter = Bun.file(import.meta.dir + '/head-reads');
  const reads = await counter.exists() ? Number(await counter.text()) : 0;
  const index = prView ? reads : Math.max(0, reads - 1);
  head = s.heads[Math.min(index, s.heads.length - 1)];
  if (prView) await Bun.write(counter, String(reads + 1));
}
let value;
if (prView) {
  value = { mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: '', headRefOid: 'head', headRefName: 'feature', baseRefName: 'main', state: 'OPEN', mergedAt: null, isDraft: false, ...s.facts };
  if (s.heads) value.headRefOid = head;
} else if (args[0] === 'pr' && args[1] === 'checks') {
  if (s.fast === 'reported') value = s.checks ?? [{ name: 'third-party', state: 'SUCCESS', bucket: 'pass' }];
  else if (s.fast === 'empty') value = [];
  else fail(s.fast === 'error' ? 'HTTP 401' : "no checks reported on the 'feature' branch");
} else if (args.some(a => a.includes('query PrCheckRollup'))) {
  if (s.rollup === 'error') fail('HTTP 502');
  const commit = { oid: head, statusCheckRollup: s.rollup === 'contexts' ? { contexts: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } } : null };
  value = { data: { repository: { pullRequest: { commits: { nodes: s.rollup === 'missing-head' ? [] : [{ commit }] } } } } };
} else if (args.some(a => a.includes('/check-runs?'))) {
  const match = args.find(a => a.includes('/check-runs?')).match(/\/check-suites\/(\d+)\/check-runs\?filter=latest&per_page=100$/);
  if (!match || !args.includes('--paginate') || !args.includes('--slurp')) fail('wrong check run request');
  value = s.checkRuns?.[match[1]];
  if (value === null) fail('HTTP 502: Bad Gateway');
  if (value === undefined) fail('unexpected check run request');
} else if (args.some(a => a.includes('/actions/runs?'))) {
  if (!args.some(a => a.endsWith('/actions/runs?head_sha=' + head + '&per_page=100'))) fail('wrong workflow run head');
  if (!args.includes('--paginate') || !args.includes('--slurp')) fail('pagination required');
  if (s.workflowRuns === undefined) fail('unexpected workflow run request');
  value = s.workflowRuns;
} else if (args.some(a => a.includes('/check-suites'))) {
  if (s.suites === 'error') fail('HTTP 403');
  if (!args.some(a => a.includes('/commits/' + head + '/check-suites?'))) fail('wrong suite head');
  if (!args.includes('--paginate') || !args.includes('--slurp')) fail('pagination required');
  value = s.pages ?? [{ check_suites: s.suites ?? [] }];
} else if (args.some(a => a.includes('query PrCommitStatuses'))) {
  value = { data: { repository: { pullRequest: { commits: { nodes: (s.commits ?? [{ oid: head, state: null }]).map(c => ({ commit: { oid: c.oid, statusCheckRollup: c.state === null ? null : { state: c.state } } })) } } } } };
} else if (args.some(a => a.includes('query ReviewThreads'))) {
  value = { data: { repository: { pullRequest: { reviewThreads: { nodes: s.threads ?? [], pageInfo: { hasNextPage: false, endCursor: null } } } } } };
} else fail('unexpected fixture command');
console.log(JSON.stringify(value));
`, { mode: 0o755 });
    const cliProgram = `import { main } from ${JSON.stringify(import.meta.dir + "/cli.ts")};
import { GhGitHubReader } from ${JSON.stringify(import.meta.dir + "/github.ts")};
let now = 0;
process.exitCode = await main(process.argv.slice(2), {
  reader: new GhGitHubReader(${typeof scenario.now === "number" ? `() => ${scenario.now}` : ""}),
  clock: { now: () => now, observedAt: () => new Date(now * 1000).toISOString(), sleep: async seconds => { now += seconds; if (now > 3600) throw new Error('polling did not terminate'); } },
  stdout: value => process.stdout.write(value), stderr: value => process.stderr.write(value),
});`;
    writeFileSync(join(directory, "cli.ts"), cliProgram);
    return spawnSync(process.execPath, program ? ["-e", program] : [join(directory, "cli.ts"), "--owner", "owner", "--repo", "repo", "--pr", "45", "--max-query-errors", "1", ...args], {
      encoding: "utf8", timeout: 5000,
      env: { ...process.env, PATH: directory + ":" + process.env.PATH },
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export const suite = (fields: Record<string, unknown> = {}) => ({
  head_sha: "head", status: "completed", conclusion: "action_required",
  app: { slug: "github-actions" }, latest_check_runs_count: 0, ...fields,
});
