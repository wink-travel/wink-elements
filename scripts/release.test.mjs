// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

// Husky runs this suite from a git hook, whose GIT_* variables would aim git at this repository.
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));

// A checkout with a bare origin, release 1.0.4, one feature commit, and a stub gh.
function repository() {
  const root = mkdtempSync(join(tmpdir(), 'release-'));
  roots.push(root);
  const work = join(root, 'work');
  const env = {
    ...cleanEnv,
    PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`,
    GH_LOG: join(root, 'gh.log'),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.com',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.com',
  };
  const git = (...args) => execFileSync('git', args, { cwd: work, env, encoding: 'utf8' }).trim();
  const commit = (subject) => {
    writeFileSync(join(work, 'file.txt'), `${subject}\n`);
    git('add', '-A');
    git('commit', '-qm', subject);
    return git('rev-parse', 'HEAD');
  };

  mkdirSync(join(root, 'bin'));
  writeFileSync(
    join(root, 'bin', 'gh'),
    `#!/bin/sh
echo "$@" >> "$GH_LOG"
if [ "$1 $2" = "pr create" ]; then
  [ ! -f "$GH_LOG.fail-pr" ] || { rm "$GH_LOG.fail-pr"; echo "pr create failed" >&2; exit 1; }
  touch "$GH_LOG.pr"
fi
if [ "$1 $2" = "pr list" ]; then
  if [ -f "$GH_LOG.pr" ]; then echo 1; else echo 0; fi
fi
if [ "$1 $2" = "release view" ]; then
  grep -q "^release create $3 " "$GH_LOG" && exit 0
  echo "release not found" >&2
  exit 1
fi
`,
  );
  chmodSync(join(root, 'bin', 'gh'), 0o755);

  mkdirSync(work);
  execFileSync('git', ['init', '-q', '--bare', '-b', 'master', join(root, 'origin.git')], { env });
  git('init', '-q', '-b', 'master');
  cpSync('release.bash', join(work, 'release.bash'));
  cpSync('scripts', join(work, 'scripts'), { recursive: true });
  writeFileSync(join(work, 'package.json'), '{ "name": "x", "version": "1.0.4" }\n');
  writeFileSync(join(work, 'CHANGELOG.md'), '## 1.0.4\n');
  commit('chore: start');
  git('tag', '1.0.4');
  const feature = commit('feat: shiny thing');
  git('remote', 'add', 'origin', join(root, 'origin.git'));
  git('push', '-q', 'origin', 'master', '--tags');

  const release = (...args) =>
    spawnSync('/bin/bash', ['release.bash', ...args], { cwd: work, env, encoding: 'utf8' });
  const ghLog = () => (existsSync(env.GH_LOG) ? readFileSync(env.GH_LOG, 'utf8') : '');
  const origin = (...args) => git('--git-dir', join(root, 'origin.git'), ...args);
  const failNextPr = () => writeFileSync(`${env.GH_LOG}.fail-pr`, '');
  return { git, commit, feature, release, ghLog, origin, failNextPr };
}

const record = (repo, ...extra) => repo.release('--commit', repo.feature, '--version', '1.1.0', '--yes', ...extra);

describe('release.bash', () => {
  it('tags the commit, creates the release and opens the changelog pull request', () => {
    const repo = repository();
    const master = repo.origin('rev-parse', 'master');
    const result = record(repo);
    expect(result.status, result.stderr).toBe(0);
    expect(repo.origin('rev-parse', '1.1.0^{commit}')).toBe(repo.feature);
    expect(JSON.parse(repo.origin('show', 'release/1.1.0:package.json')).version).toBe('1.1.0');
    expect(repo.origin('show', 'release/1.1.0:CHANGELOG.md')).toMatch(/shiny thing[\s\S]*## 1\.0\.4/);
    expect(repo.ghLog()).toContain('release create 1.1.0');
    expect(repo.ghLog()).toContain('pr create');
    expect(repo.origin('rev-parse', 'master')).toBe(master);
    expect(repo.git('status', '--porcelain')).toBe('');
  });

  it('records the named commit when master is ahead', () => {
    const repo = repository();
    repo.commit('feat: later thing');
    repo.git('push', '-q', 'origin', 'master');
    expect(record(repo).status).toBe(0);
    expect(repo.origin('rev-parse', '1.1.0^{commit}')).toBe(repo.feature);
    expect(repo.origin('show', 'release/1.1.0:CHANGELOG.md')).not.toContain('later thing');
  });

  it('changes nothing on a dry run', () => {
    const repo = repository();
    expect(record(repo, '--dry-run').status).toBe(0);
    expect(repo.origin('tag', '--list')).toBe('1.0.4');
    expect(repo.origin('branch', '--list', 'release/*')).toBe('');
    expect(repo.ghLog()).not.toContain('release create');
  });

  it('refuses a commit that is not on origin/master', () => {
    const repo = repository();
    const local = repo.commit('feat: unreviewed');
    const result = repo.release('--commit', local, '--version', '1.1.0', '--yes');
    expect(result.status).toBe(1);
    expect(repo.git('tag', '--list')).toBe('1.0.4');
  });

  it('refuses a commit the previous release already holds', () => {
    const repo = repository();
    const old = repo.git('rev-parse', '1.0.4');
    expect(repo.release('--commit', old, '--version', '1.0.5', '--yes').status).toBe(1);
  });

  it('does nothing for a release already recorded', () => {
    const repo = repository();
    record(repo);
    expect(record(repo).status).toBe(0);
    expect(repo.ghLog().match(/^pr create/gm)).toHaveLength(1);
    expect(repo.ghLog().match(/^release create/gm)).toHaveLength(1);
  });

  it('creates a GitHub release that a recorded tag is missing', () => {
    const repo = repository();
    repo.git('tag', '1.1.0', repo.feature);
    repo.git('push', '-q', 'origin', 'refs/tags/1.1.0');
    expect(record(repo).status).toBe(0);
    expect(repo.ghLog()).toContain('release create 1.1.0');
  });

  it('opens the missing pull request when run again after it failed', () => {
    const repo = repository();
    repo.failNextPr();
    expect(record(repo).status).toBe(1);
    const retry = record(repo);
    expect(retry.status, retry.stderr).toBe(0);
    expect(repo.ghLog().match(/^pr create/gm)).toHaveLength(2);
    expect(repo.ghLog().match(/^release create/gm)).toHaveLength(1);
  });

  it('writes the changelog entry for a tag that has no release or pull request', () => {
    const repo = repository();
    repo.git('tag', '1.1.0', repo.feature);
    repo.git('push', '-q', 'origin', 'refs/tags/1.1.0');
    expect(record(repo).status).toBe(0);
    expect(repo.origin('show', 'release/1.1.0:CHANGELOG.md')).toContain('shiny thing');
  });

  it('refuses a version that is not higher than the last release', () => {
    const repo = repository();
    expect(repo.release('--commit', repo.feature, '--version', '0.9.0', '--yes').status).toBe(1);
    expect(repo.origin('tag', '--list')).toBe('1.0.4');
  });

  it('exits 2 without a version', () => {
    const repo = repository();
    expect(repo.release('--commit', repo.feature).status).toBe(2);
  });
});
