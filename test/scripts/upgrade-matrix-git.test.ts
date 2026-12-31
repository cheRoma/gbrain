import { test, expect } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { candidateCommit, releaseCommit } from '../../scripts/upgrade-matrix/git.ts';

test('publisher releases ignore fork tags; clean cells fetch releases and candidates from separate origins', () => {
  const dir = mkdtempSync(join(tmpdir(), 'upgrade-git-'));
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
  const init = (name: string, version: string) => {
    const root = join(dir, name);
    mkdirSync(root);
    git(root, 'init', '-q');
    git(root, 'config', 'user.name', 'Example');
    git(root, 'config', 'user.email', 'example@example.invalid');
    writeFileSync(join(root, 'VERSION'), version);
    git(root, 'add', 'VERSION');
    git(root, 'commit', '-qm', 'fixture');
    git(root, 'tag', 'v1.0.0.0');
    git(root, 'tag', 'stable');
    return root;
  };
  try {
    const publisher = init('publisher', '1.0.0.0');
    const fork = init('fork', '2.0.0.0');
    const checkout = join(dir, 'checkout');
    git(dir, 'clone', '-q', fork, checkout);
    const upstreamSha = git(publisher, 'rev-parse', 'HEAD');
    const forkSha = git(fork, 'rev-parse', 'HEAD');
    expect(releaseCommit(checkout, 'v1.0.0.0', undefined, publisher)).toBe(upstreamSha);
    expect(releaseCommit(checkout, 'stable', undefined, publisher)).toBe(upstreamSha);
    expect(git(checkout, 'rev-parse', 'refs/tags/stable')).toBe(forkSha);
    expect(() => releaseCommit(checkout, 'v1.0.0.0', forkSha, publisher)).toThrow('no longer matches');
    const cell = join(dir, 'cell');
    git(dir, 'clone', '-q', fork, cell);
    expect(releaseCommit(cell, 'v1.0.0.0', upstreamSha, publisher)).toBe(upstreamSha);
    writeFileSync(join(fork, 'VERSION'), '2.0.0.1');
    git(fork, 'commit', '-qam', 'candidate');
    const candidate = git(fork, 'rev-parse', 'HEAD');
    expect(candidateCommit(cell, candidate)).toBe(candidate);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
