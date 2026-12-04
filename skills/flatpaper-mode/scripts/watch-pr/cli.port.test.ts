import { describe, expect, it } from "bun:test";
import { runPort } from "./port.test-helper.ts";

it("names absent checks in pretty status and READY output", () => {
  const status = runPort({}, ["--status-only", "--pretty"]);
  expect(status.status).toBe(0);
  expect(status.stdout).toContain("⏳ no checks reported yet");
  const ready = runPort({}, ["--pretty"]);
  expect(ready.status).toBe(0);
  expect(ready.stdout).toContain("checks=none reported on the head commit");
});

it("does not report a fresh head with empty rollup and suites READY", () => {
  for (const scenario of [{}, { suites: [{ head_sha: "head", status: "queued", conclusion: null, app: { slug: "third-party" }, latest_check_runs_count: 0 }] }]) {
    const result = runPort(scenario, ["--timeout", "5", "--interval", "60"]);
    expect(result.status).toBe(5);
    expect(result.stdout).not.toContain('"kind":"READY"');
    expect(JSON.parse(result.stdout.trim().split("\n").at(-1)!)).toMatchObject({ kind: "TIMEOUT", reason: { kind: "checks-unreported" } });
  }
});

describe("--head", () => {
  it("keeps rejecting a previously seen head after the pushed head appears", () => {
    const previous = "a".repeat(40);
    const pushed = "b".repeat(40);
    const later = "c".repeat(40);
    const result = runPort({
      heads: [previous, pushed, previous, previous, previous, later, later],
      fast: "reported",
      commits: [previous, pushed, later].map(oid => ({ oid, state: "SUCCESS" })),
    }, ["--head", pushed, "--max-query-errors", "5"]);
    expect(result.status).toBe(0);
    const retry = { kind: "RETRY", failure: { kind: "snapshot-changed", retryable: true } };
    const verdicts = result.stdout.trim().split("\n").map(line => JSON.parse(line));
    expect(verdicts).toMatchObject([retry, retry, retry, retry, { kind: "READY" }]);
  });

  it("matches uppercase short SHAs against the reported head", () => {
    const headRefOid = "abcdef1234567890abcdef1234567890abcdef12";
    const result = runPort({ facts: { headRefOid } }, [
      "--head", "ABCDEF1", "--status-only",
    ]);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      kind: "STATUS",
      rows: [{ facts: { headRefOid } }],
    });
  });

  it("rejects invalid commit SHAs as usage errors", () => {
    for (const value of ["", "abc12", "HEAD", "abcdefg", "a".repeat(41)]) {
      const result = runPort({}, ["--head", value]);
      expect(result.status).toBe(64);
      expect(result.stderr).toContain("commit SHA");
    }
  });

  it("rejects --head with either stack mode", () => {
    for (const mode of ["--stack", "--queued-stack"]) {
      const result = runPort({}, ["--head", "abcdef1", mode]);
      expect(result.status).toBe(64);
      expect(result.stderr).toContain("--head watches one PR");
    }
  });
});
