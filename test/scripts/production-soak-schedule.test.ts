/**
 * Runs the real scheduler against Git fixtures. Historical compatibility tags
 * must not dispatch a workflow they predate; eligible releases still dispatch.
 * A removed workflow, unreadable API or prior failed soak must remain visible.
 */
import { describe, expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';

const WORKFLOW_PATH = '.github/workflows/production-soak.yml';
const scheduler = load(readFileSync(join(import.meta.dir, '../../.github/workflows/production-soak-schedule.yml'), 'utf8')) as {
  jobs: { schedule: { steps: Array<{ id?: string; run?: string }> } };
};
const script = scheduler.jobs.schedule.steps.find(s => s.id === 'schedule-dispatch')!.run!;

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'soak-release-eligibility-'));
  const repo = join(dir, 'repo');
  const bin = join(dir, 'bin');
  mkdirSync(repo);
  mkdirSync(bin);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'ci@example.invalid');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  writeFileSync(join(repo, 'VERSION'), '0.60.48.0\n');
  git('add', 'VERSION');
  git('commit', '-qm', 'Historical release');
  git('tag', 'v0.60.48.0');
  writeFileSync(join(repo, 'VERSION'), '0.60.49.0\n');
  git('add', 'VERSION');
  git('commit', '-qm', 'Second historical release');
  git('tag', 'v0.60.49.0');
  const oldSha = git('rev-parse', 'HEAD');
  mkdirSync(join(repo, '.github/workflows'), { recursive: true });
  writeFileSync(join(repo, WORKFLOW_PATH), 'name: Production soak\non:\n  workflow_dispatch:\n');
  git('add', WORKFLOW_PATH);
  git('commit', '-qm', 'Introduce soak workflow');

  writeFileSync(join(bin, 'gh'), `#!/bin/bash
set -euo pipefail
if [ "$1" = api ]; then
  [ "\${FAIL_API:-0}" = 0 ] || { echo "API unavailable" >&2; exit 1; }
  case "$*" in
    */jobs*) printf '%s\\n' '{"jobs":[{"name":"plan","conclusion":"failure"}]}' ;;
    *) cat "$RUNS_FILE" ;;
  esac
elif [ "$1" = workflow ] && [ "$2" = run ]; then
  echo "$*" >> "$GH_LOG"
else
  exit 9
fi
`, { mode: 0o755 });

  return {
    git, oldSha,
    close: () => rmSync(dir, { recursive: true, force: true }),
    run(runs: unknown[] = [], failApi = false) {
      const log = join(dir, 'dispatch.log');
      const summary = join(dir, 'summary');
      const runsFile = join(dir, 'runs.json');
      writeFileSync(log, '');
      writeFileSync(summary, '');
      writeFileSync(runsFile, JSON.stringify({ workflow_runs: runs }));
      const result = spawnSync('bash', ['-euo', 'pipefail', '-c', script], {
        cwd: repo, encoding: 'utf8',
        env: {
          PATH: `${bin}:${process.env.PATH ?? '/usr/bin:/bin'}`, HOME: dir,
          GITHUB_REPOSITORY: 'example/fork', GITHUB_RUN_ID: '99',
          GITHUB_STEP_SUMMARY: summary, GH_LOG: log, RUNS_FILE: runsFile,
          FAIL_API: failApi ? '1' : '0',
        },
      });
      return { ...result, dispatches: readFileSync(log, 'utf8'), summary: readFileSync(summary, 'utf8') };
    },
  };
}

describe('production soak release eligibility', () => {
  test('historical tags are skipped using their tree, not the current checkout', () => {
    const f = fixture();
    try {
      const r = f.run();
      expect(r.status, r.stderr).toBe(0);
      expect(r.dispatches).toBe('');
      expect(r.stdout).toContain('Skipping v0.60.49.0: predates the production soak workflow');
      expect(r.stdout).toContain('Skipping v0.60.48.0: predates the production soak workflow');
      expect(r.summary).toContain('no eligible release');
    } finally { f.close(); }
  });

  test('a release containing the workflow is dispatched on its own tag', () => {
    const f = fixture();
    try {
      f.git('tag', 'v0.60.800.0');
      const r = f.run();
      expect(r.status, r.stderr).toBe(0);
      expect(r.dispatches.trim()).toBe('workflow run production-soak.yml -R example/fork --ref v0.60.800.0');
    } finally { f.close(); }
  });

  test('a later release that removed the workflow fails instead of silently skipping', () => {
    const f = fixture();
    try {
      f.git('rm', WORKFLOW_PATH);
      f.git('commit', '-qm', 'Remove workflow');
      f.git('tag', 'v0.60.801.0');
      const r = f.run();
      expect(r.status).toBe(1);
      expect(r.dispatches).toBe('');
      expect(r.stdout).toContain('production soak workflow was removed');
    } finally { f.close(); }
  });

  test('a runs API failure is still an error when all tags predate the workflow', () => {
    const f = fixture();
    try {
      const r = f.run([], true);
      expect(r.status).toBe(1);
      expect(r.dispatches).toBe('');
      expect(r.stderr).toContain('API unavailable');
    } finally { f.close(); }
  });

  test('a merge cannot hide the workflow history in its second parent', () => {
    const f = fixture();
    try {
      f.git('checkout', '-qb', 'legacy', f.oldSha);
      f.git('merge', '--no-ff', '-s', 'ours', 'main', '-m', 'Merge without the workflow');
      f.git('tag', 'v0.60.802.0');
      const r = f.run();
      expect(r.status).toBe(1);
      expect(r.dispatches).toBe('');
      expect(r.stdout).toContain('production soak workflow was removed');
    } finally { f.close(); }
  });

  test('no eligible candidate does not hide a prior failed release soak', () => {
    const f = fixture();
    try {
      const r = f.run([{ id: 7, status: 'completed', conclusion: 'failure', head_sha: f.oldSha,
        head_branch: 'v0.60.49.0', html_url: 'https://example.invalid/runs/7' }]);
      expect(r.status).toBe(1);
      expect(r.dispatches).toBe('');
      expect(r.summary).toContain('Latest completed release soak FAILED');
    } finally { f.close(); }
  });
});
