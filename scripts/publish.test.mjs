// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const CLI = resolve('scripts/publish.mjs');
const integrityOf = (content) => `sha512-${createHash('sha512').update(content).digest('base64')}`;
const dirs = [];
afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

// An unpacked bundle plus a stub npm that logs its arguments and answers `view` from the environment.
function deploy(environment, { versions = ['1.0.4'], integrity = '', viewFails = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'publish-'));
  dirs.push(dir);
  const manifest = { name: '@wink-travel/elements', sha: 'a'.repeat(40), rcVersion: '1.0.5-rc.7', version: '1.0.5' };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  writeFileSync(join(dir, 'rc.tgz'), 'candidate');
  writeFileSync(join(dir, 'release.tgz'), 'release');
  writeFileSync(
    join(dir, 'npm'),
    `#!/bin/sh
echo "$@" >> "$NPM_LOG"
[ "$1" = view ] || exit 0
[ -z "$VIEW_FAILS" ] || { echo "npm error code E401" >&2; exit 1; }
case "$*" in *dist.integrity*) echo "$VIEW_INTEGRITY" ;; *) echo "$VIEW_JSON" ;; esac
`,
  );
  chmodSync(join(dir, 'npm'), 0o755);
  const log = join(dir, 'npm.log');
  const result = spawnSync(process.execPath, [CLI, environment], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env.PATH}`,
      NPM_LOG: log,
      VIEW_FAILS: viewFails ? '1' : '',
      VIEW_INTEGRITY: integrity,
      VIEW_JSON: JSON.stringify({ versions, 'dist-tags': { latest: '1.0.4' } }),
    },
  });
  return { status: result.status, log: existsSync(log) ? readFileSync(log, 'utf8') : '' };
}

describe('publish.mjs', () => {
  it('publishes nothing when the registry cannot be read', () => {
    const { status, log } = deploy('production', { viewFails: true });
    expect(status).not.toBe(0);
    expect(log).not.toMatch(/^(publish|dist-tag)/m);
  });
  it('publishes a new release as latest', () => {
    const { status, log } = deploy('production');
    expect(status).toBe(0);
    expect(log).toContain('publish ./release.tgz --access public --tag latest');
  });
  it('only moves latest when the same release is already published', () => {
    const { status, log } = deploy('production', { versions: ['1.0.4', '1.0.5'], integrity: integrityOf('release') });
    expect(status).toBe(0);
    expect(log).toContain('dist-tag add @wink-travel/elements@1.0.5 latest');
    expect(log).not.toMatch(/^publish/m);
  });
  it('refuses a new release below one already published, even after a rollback', () => {
    const { status, log } = deploy('production', { versions: ['1.0.4', '1.1.0'] });
    expect(status).toBe(1);
    expect(log).not.toMatch(/^publish/m);
  });
  it('publishes the candidate as next on staging', () => {
    const { status, log } = deploy('staging');
    expect(status).toBe(0);
    expect(log).toContain('publish ./rc.tgz --access public --tag next');
  });
  it('rejects an unknown environment', () => {
    expect(deploy('prod').status).toBe(2);
  });
});
