// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const roots = [];
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })));

// Husky runs this suite from a git hook, whose GIT_* variables would aim git at this repository.
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const SHA = 'b'.repeat(40);

// An unpacked bundle, an origin whose release.bash logs its arguments, and a stub gh.
function bundle() {
  const root = mkdtempSync(join(tmpdir(), 'record-'));
  roots.push(root);
  const env = {
    ...cleanEnv,
    PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: '/dev/null',
    RELEASE_LOG: join(root, 'release.log'),
    RECORD_REPO_URL: join(root, 'origin'),
    GH_TOKEN: 'token',
  };
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin', 'gh'), '#!/bin/sh\nprintf "42\\toctocat\\n"\n');
  chmodSync(join(root, 'bin', 'gh'), 0o755);

  const origin = join(root, 'origin');
  mkdirSync(origin);
  writeFileSync(join(origin, 'release.bash'), '#!/bin/sh\necho "$@" > "$RELEASE_LOG"\n');
  chmodSync(join(origin, 'release.bash'), 0o755);
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: origin, env });
  git('init', '-q', '-b', 'master');
  git('add', '-A');
  git('commit', '-qm', 'chore: start');

  const dir = join(root, 'bundle');
  mkdirSync(dir);
  cpSync('scripts/recordRelease.bash', join(dir, 'recordRelease.bash'));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ sha: SHA, version: '1.1.0' }));
  const record = (overrides = {}) =>
    spawnSync('/bin/bash', ['recordRelease.bash'], { cwd: dir, env: { ...env, ...overrides }, encoding: 'utf8' });
  return { record, log: () => readFileSync(env.RELEASE_LOG, 'utf8').trim() };
}

describe('recordRelease.bash', () => {
  it('runs release.bash from a clone with the commit and version of the bundle', () => {
    const { record, log } = bundle();
    const result = record();
    expect(result.status, result.stderr).toBe(0);
    expect(log()).toBe(`--commit ${SHA} --version 1.1.0 --yes`);
  });

  it('says the package is published when it cannot record', () => {
    const result = bundle().record({ GH_TOKEN: '' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('published, but the release was not recorded');
    expect(result.stderr).toContain('no newer release');
  });
});
