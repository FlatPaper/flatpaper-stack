import { describe, expect, it } from "bun:test";
import { PR_COMMIT_STATUS_QUERY, parseSuiteRead } from "./github.ts";
import { runPort, suite } from "./port.test-helper.ts";

const unsettledSuiteChecks = (...args: Parameters<typeof parseSuiteRead>) =>
  parseSuiteRead(...args).checks;

const program = `import { GhGitHubReader, resolveChecks, WatcherQueryError } from ${JSON.stringify(import.meta.dir + "/github.ts")};
try {
  console.log(JSON.stringify(await resolveChecks(new GhGitHubReader(), { owner: 'owner', repo: 'repo', number: 45 })));
} catch (error) {
  if (!(error instanceof WatcherQueryError)) throw error;
  console.log(JSON.stringify(error.failure));
  process.exit(7);
}`;

it("confirms no checks through both check reads", () => {
  const result = runPort({}, [], program);
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({ kind: "no-checks" });
});

it("fails closed on one-sided absence, missing heads, and failed queries", () => {
  for (const scenario of [{ fast: "error" }, { fast: "empty" }, { rollup: "contexts" }, { rollup: "missing-head" }, { rollup: "error" }]) {
    const result = runPort(scenario, [], program);
    expect(result.status).toBe(7);
    expect(JSON.parse(result.stdout)).toMatchObject({ retryable: true });
  }
});

it("reads unsettled suites as failed or pending checks when no checks are reported", () => {
  for (const conclusion of ["action_required", "failure", "cancelled", "timed_out", "startup_failure", "stale"]) {
    expect(unsettledSuiteChecks([{ check_suites: [suite({ conclusion })] }], "head", "no-checks"))
      .toMatchObject([{ kind: "failed", reportedState: conclusion.toUpperCase() }]);
  }
  for (const fields of [
    ...["queued", "in_progress", "waiting", "requested"].map(status => ({ status, conclusion: null })),
    { status: "queued", conclusion: null, app: null },
    { status: "queued", conclusion: null, app: {} },
    { status: "queued", conclusion: null, app: { slug: "claude" }, latest_check_runs_count: 1 },
    { status: "queued", conclusion: null, app: { slug: "claude" }, latest_check_runs_count: null },
  ]) {
    expect(unsettledSuiteChecks([{ check_suites: [suite(fields)] }], "head", "no-checks"))
      .toMatchObject([{ kind: "pending" }]);
  }
});

it("validates every suite page and its head identity", () => {
  for (const pages of [[], [{}], [{ check_suites: [suite({ head_sha: "other" })] }], [{ check_suites: [suite({ conclusion: null })] }]]) {
    expect(() => unsettledSuiteChecks(pages, "head", "no-checks")).toThrow();
  }
});

it("ignores clean suites and another app's idle suites in either reading", () => {
  for (const kind of ["reported", "no-checks"] as const) {
    for (const fields of [
      ...["success", "neutral", "skipped"].map(conclusion => ({ conclusion })),
      { status: "queued", conclusion: null, app: { slug: "claude" } },
    ]) expect(unsettledSuiteChecks([{ check_suites: [suite(fields)] }], "head", kind)).toEqual([]);
  }
});

it("counts only unseen approval gates and unstarted Actions beside reported checks", () => {
  for (const fields of [
    { conclusion: "failure" }, { conclusion: "cancelled" },
    { latest_check_runs_count: 1 },
    { status: "in_progress", conclusion: null, latest_check_runs_count: 2 },
    { status: "in_progress", conclusion: null, app: { slug: "wip" } },
  ]) expect(unsettledSuiteChecks([{ check_suites: [suite(fields)] }], "head", "reported")).toEqual([]);
  expect(unsettledSuiteChecks([{ check_suites: [suite({ app: { slug: "gate", name: "Gate" } })] }], "head", "reported"))
    .toMatchObject([{ kind: "failed", name: "Gate check suite", reportedState: "ACTION_REQUIRED" }]);
});

it("leaves suite inspection to the snapshot after resolving reported checks", () => {
  const result = runPort({ fast: "reported", suites: "error" }, [], program);
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ kind: "reported", source: "gh-pr-checks", checks: [{ name: "third-party" }] });
});

it("keeps commit ids in the history query for head matching and previous CI", () => {
  expect(PR_COMMIT_STATUS_QUERY).toMatch(/commit\s*\{\s*oid\s+statusCheckRollup/);
});

describe("an Actions workflow between jobs", () => {
  const now = Date.parse("2026-12-04T03:00:00Z");
  const ago = (seconds: number) => new Date(now - seconds * 1_000).toISOString();
  const done = (seconds: number) => ({
    status: "completed",
    completed_at: ago(seconds),
  });
  const started = (status: string, seconds: number) => ({
    status,
    started_at: ago(seconds),
  });
  const runPages = (...runs: Record<string, unknown>[]) => [{ check_runs: runs }];
  const activeSuite = (id: number, fields: Record<string, unknown> = {}) =>
    suite({
      id,
      status: "in_progress",
      conclusion: null,
      latest_check_runs_count: 1,
      ...fields,
    });
  const fixture = (
    checkRuns: Record<number, unknown>,
    paths: Record<number, string> = {}
  ) => ({
    now,
    fast: "reported",
    commits: [{ oid: "head", state: "SUCCESS" }],
    suites: Object.keys(checkRuns).map((id) => activeSuite(Number(id))),
    checkRuns,
    workflowRuns: [
      { workflow_runs: [] },
      {
        workflow_runs: Object.entries(paths).map(([id, path]) => ({
          check_suite_id: Number(id),
          head_sha: "head",
          path,
        })),
      },
    ],
  });
  const status = (scenario: Record<string, unknown>) => {
    const result = runPort(scenario, ["--status-only"]);
    expect(result.status).toBe(0);
    return JSON.parse(result.stdout).rows[0].ci;
  };
  const pendingSuite = {
    kind: "pending",
    name: "GitHub Actions check suite",
    reportedState: "IN_PROGRESS",
    description: "has not finished",
    link: "",
    workflow: "",
  };

  it("reads jobs only for unfinished Actions suites with runs beside reported checks", () => {
    for (const state of ["in_progress", "QUEUED"]) {
      const candidate = activeSuite(7, { status: state });
      const read = parseSuiteRead([{ check_suites: [candidate] }], "head", "reported");
      expect(read.runningActionsSuites).toEqual([{ id: 7, status: state.toLowerCase() }]);
      expect(parseSuiteRead([{ check_suites: [candidate] }], "head", "no-checks").runningActionsSuites)
        .toEqual([]);
    }
    const ignored = [
      suite({ id: 7, conclusion: "success", latest_check_runs_count: 2 }),
      activeSuite(8, { latest_check_runs_count: 0 }),
      activeSuite(9, { app: { slug: "external-ci" } }),
      activeSuite(10, { id: null }),
    ];
    expect(parseSuiteRead([{ check_suites: ignored }], "head", "reported").runningActionsSuites)
      .toEqual([]);
  });

  it("keeps a head pending through the two-minute window after a job finishes", () => {
    const pages = [...runPages(done(400)), ...runPages(done(120))];
    expect(status(fixture({ 9333: pages }))).toMatchObject({
      kind: "ci-pending",
      pending: [pendingSuite],
    });
    const result = runPort(fixture({ 9333: runPages(done(5)) }), [
      "--timeout", "5", "--interval", "60",
    ]);
    expect(result.status).toBe(5);
    expect(JSON.parse(result.stdout.trim().split("\n").at(-1)!)).toMatchObject({
      kind: "TIMEOUT",
      reason: { kind: "pending-checks" },
    });
  });

  it("uses the completion time for an uppercase COMPLETED check run", () => {
    const ci = status(fixture({
      9333: runPages({ status: "COMPLETED", completed_at: ago(5) }),
    }));
    expect(ci).toMatchObject({ kind: "ci-pending", pending: [pendingSuite] });
  });

  it("lets the head settle when the suite has no recent activity", () => {
    const scenario = fixture({
      9333: runPages(done(121)),
      9334: runPages(done(30 * 24 * 3600)),
      9335: runPages(done(4000), started("in_progress", 4000)),
      9336: runPages(),
    });
    expect(status({ ...scenario, workflowRuns: undefined })).toMatchObject({
      kind: "ci-clean",
      pending: [],
    });
  });

  it("keeps the head pending when the next job appears", () => {
    const ci = status(fixture({
      9333: runPages(done(5), started("queued", 1)),
      9334: runPages(done(4000), started("in_progress", 1)),
      9335: runPages(done(4000), started("QUEUED", 1)),
    }));
    expect(ci.pending).toEqual([pendingSuite, pendingSuite, pendingSuite]);
  });

  it("leaves a workflow whose only job is already in progress to the reported checks", () => {
    expect(status(fixture({ 9333: runPages(started("in_progress", 1)) }))).toMatchObject({
      kind: "ci-clean",
      pending: [],
    });
  });

  it("leaves an uppercase IN_PROGRESS check run to the reported checks", () => {
    expect(status(fixture({ 9333: runPages(started("IN_PROGRESS", 1)) }))).toMatchObject({
      kind: "ci-clean",
      pending: [],
    });
  });

  it("keeps a recently queued first job pending even if no job has finished", () => {
    const ci = status(fixture({
      9333: runPages(started("queued", 1)),
      9334: runPages(started("queued", 120)),
      9335: runPages(started("queued", 121)),
    }, { 9334: ".github/workflows/ci.yml" }));
    expect(ci.pending).toEqual([pendingSuite, pendingSuite]);
  });

  it("counts unstarted first jobs beside running jobs and in waiting states", () => {
    const ci = status(fixture({
      9333: runPages(started("in_progress", 2), started("queued", 1)),
      9334: runPages(started("queued", 1), started("in_progress", 2)),
      9335: runPages(started("waiting", 1)),
      9336: runPages(started("pending", 1)),
      9337: runPages(started("requested", 1)),
    }));
    expect(ci.pending).toEqual(Array(5).fill(pendingSuite));
  });

  it("excludes Copilot's queued review without excluding other dynamic workflows", () => {
    const copilot = "dynamic/agents/copilot-pull-request-reviewer";
    expect(status(fixture(
      { 9333: runPages(started("queued", 1)) },
      { 9333: copilot }
    ))).toMatchObject({ kind: "ci-clean", pending: [] });
    const ci = status(fixture({
      9333: runPages(started("queued", 1)),
      9334: runPages(started("queued", 1)),
      9335: runPages(done(5)),
    }, {
      9333: copilot,
      9334: "dynamic/github-code-scanning/codeql",
      9335: ".github/workflows/ci.yml",
    }));
    expect(ci.pending).toEqual([pendingSuite, pendingSuite]);
  });

  it("fails closed with a retryable query error if check runs cannot be read or dated", () => {
    const malformed = [
      [{}],
      runPages({ status: null }),
      runPages({ status: "completed", completed_at: null }),
      runPages({ status: "completed", completed_at: "yesterday" }),
      runPages({ status: "queued", started_at: null }),
      runPages({ status: "in_progress", started_at: "soon" }),
    ];
    for (const pages of [null, ...malformed]) {
      const result = runPort(fixture({ 9333: pages }), ["--status-only"]);
      expect(result.status).toBe(7);
      expect(JSON.parse(result.stdout)).toMatchObject({
        kind: "BLOCKER",
        blocker: {
          kind: "status-query",
          failure: pages === null
            ? { kind: "command-exit", retryable: true, code: 1 }
            : { kind: "missing-key", retryable: true },
        },
      });
    }
  });

  it("fails closed if an unfinished Actions suite has an invalid run count", () => {
    for (const count of [undefined, null, "0", -1, 0.5]) {
      const result = runPort({
        ...fixture({}),
        suites: [activeSuite(9333, { latest_check_runs_count: count })],
      }, ["--status-only"]);
      expect(result.status).toBe(7);
      expect(JSON.parse(result.stdout)).toMatchObject({
        kind: "BLOCKER",
        blocker: {
          kind: "status-query",
          failure: {
            kind: "missing-key",
            retryable: true,
            detail: expect.stringContaining("check suite.latest_check_runs_count"),
          },
        },
      });
    }
  });

  it("keeps an unfinished Actions suite with zero runs pending beside reported checks", () => {
    const ci = status({
      ...fixture({}),
      suites: [activeSuite(9333, { latest_check_runs_count: 0 })],
    });
    expect(ci).toMatchObject({
      kind: "ci-pending",
      pending: [{ kind: "pending", reportedState: "IN_PROGRESS" }],
    });
  });
});
