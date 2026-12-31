import { execFileSync, spawnSync } from 'node:child_process';

export const RELEASE_REMOTE = 'https://github.com/garrytan/gbrain.git';
export const RELEASE_REFS = 'refs/upgrade-matrix/releases/';

/** Publisher tags live outside the checkout's tags, including a moving stable. */
export function releaseCommit(root: string, tag: string, expected?: string, remote = RELEASE_REMOTE): string {
  if (!/^(stable|v\d+\.\d+\.\d+(?:\.\d+)?)$/.test(tag)) throw new Error('invalid release tag');
  const ref = RELEASE_REFS + tag;
  execFileSync('git', ['-C', root, 'fetch', '--quiet', '--no-tags', remote, '+refs/tags/' + tag + ':' + ref], { stdio: ['ignore', 'pipe', 'pipe'] });
  const sha = execFileSync('git', ['-C', root, 'rev-parse', ref + '^{commit}'], { encoding: 'utf8' }).trim();
  if (expected && sha !== expected) throw new Error('release ' + tag + ' no longer matches the plan');
  return sha;
}

/** Candidate commits belong to the checkout's origin, independently of releases. */
export function candidateCommit(root: string, ref: string): string {
  const has = spawnSync('git', ['-C', root, 'rev-parse', '--verify', '--quiet', ref + '^{commit}'], { encoding: 'utf8' });
  if (has.status === 0) return has.stdout.trim();
  execFileSync('git', ['-C', root, 'fetch', '--quiet', '--no-tags', 'origin', ref], { stdio: ['ignore', 'pipe', 'pipe'] });
  return execFileSync('git', ['-C', root, 'rev-parse', 'FETCH_HEAD^{commit}'], { encoding: 'utf8' }).trim();
}
