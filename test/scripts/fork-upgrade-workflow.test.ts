import { describe, expect, test } from 'bun:test';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { load } from 'js-yaml';

type Step = { name?: string; id?: string; run?: string; if?: string; env?: Record<string, string> };
const workflow = load(readFileSync(new URL('../../.github/workflows/upgrade-matrix.yml', import.meta.url), 'utf8')) as {
  jobs: { plan: { steps: Step[] } };
};
const gate = workflow.jobs.plan.steps.find(s => s.name?.startsWith('Refuse a gate run'))!;
const plan = workflow.jobs.plan.steps.find(s => s.id === 'plan')!;

function run(step: Step, env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'fork-upgrade-'));
  try {
    // Capture arguments without fetching or executing a release.
    writeFileSync(join(dir, 'bun'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
    return spawnSync('bash', ['-c', step.run!], {
      encoding: 'utf8', env: { PATH: `${dir}:/usr/bin:/bin`, ...env },
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('fork upgrade workflow', () => {
  test('the gate accepts only the trusted default branch of a fork', () => {
    const env = { EVENT: 'schedule', REPO: 'example-owner/gbrain', DEFAULT_BRANCH: 'fork-main', REF: 'refs/heads/fork-main' };
    expect(gate.if).toBeUndefined();
    expect(run(gate, env).status).toBe(0);
    expect(run(gate, { ...env, REF: 'refs/heads/untrusted' }).status).not.toBe(0);
    expect(run(gate, { ...env, DEFAULT_BRANCH: '' }).status).not.toBe(0);
  });

  test('upstream still requires master even if the default branch changes', () => {
    const env = { EVENT: 'workflow_dispatch', REPO: 'garrytan/gbrain', DEFAULT_BRANCH: 'changed', REF: 'refs/heads/master' };
    expect(run(gate, env).status).toBe(0);
    expect(run(gate, { ...env, REF: 'refs/heads/changed' }).status).not.toBe(0);
    expect(run(gate, { ...env, EVENT: 'pull_request', REF: 'refs/pull/42/merge' }).status).toBe(0);
  });

  test('scheduled forks qualify their exact head, retaining the full profile', () => {
    const r = run(plan, { EVENT: 'schedule', REPO: 'example-owner/gbrain', HEAD_SHA: 'abc123', INPUT_CANDIDATE: '', INPUT_FROM: '' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('--candidate\nabc123\n--profile\nfull\n');
    const upstream = run(plan, { EVENT: 'schedule', REPO: 'garrytan/gbrain', HEAD_SHA: 'abc123' });
    expect(upstream.stdout).toContain('--candidate\n\n--profile\nfull\n');
  });

  test('dispatch respects an explicit candidate and pull requests keep their own head', () => {
    expect(run(plan, { EVENT: 'workflow_dispatch', REPO: 'example-owner/gbrain', HEAD_SHA: 'abc123', INPUT_CANDIDATE: 'def456' }).stdout)
      .toContain('--candidate\ndef456\n--profile\nfull\n');
    expect(run(plan, { EVENT: 'pull_request', REPO: 'example-owner/gbrain', PR_HEAD: 'pr123' }).stdout)
      .toContain('--candidate\npr123\n--profile\npr\n');
  });

});
