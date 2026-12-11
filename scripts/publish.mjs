// Deploy step, run in the unpacked delivery bundle: `node publish.mjs staging|production`.
// npm reads its token from NPM_CONFIG_USERCONFIG, which the deployment task writes.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { decidePublish, highestRelease } from './publish-lib.mjs';

const TARGETS = {
  staging: { versionKey: 'rcVersion', tarball: './rc.tgz', tag: 'next' },
  production: { versionKey: 'version', tarball: './release.tgz', tag: 'latest' },
};

// Throws when npm fails, so an unreadable registry is never taken for "not published".
const view = (...args) => execFileSync('npm', ['view', ...args], { encoding: 'utf8' }).trim();
const npm = (...args) => execFileSync('npm', args, { stdio: 'inherit' });

function registryState(name, version) {
  const info = JSON.parse(view(name, 'versions', 'dist-tags', '--json'));
  const versions = [info.versions].flat();
  const exists = versions.includes(version);
  const integrity = exists ? view(`${name}@${version}`, 'dist.integrity') : null;
  if (integrity === '') throw new Error(`npm returned no integrity for ${name}@${version}`);
  return { integrity, latest: info['dist-tags'].latest, highest: highestRelease(versions) };
}

const [environment] = process.argv.slice(2);
const target = TARGETS[environment];
if (!target) {
  console.error('usage: publish.mjs staging|production');
  process.exit(2);
}

const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
const version = manifest[target.versionKey];
const integrity = version && `sha512-${createHash('sha512').update(readFileSync(target.tarball)).digest('base64')}`;
const published = version ? registryState(manifest.name, version) : null;
const { action, reason } = decidePublish({ environment, version, integrity, published });

if (action === 'fail') {
  console.error(`FAIL: ${reason}`);
  process.exit(1);
}
console.log(`==> ${reason}`);
if (action === 'publish') npm('publish', target.tarball, '--access', 'public', '--tag', target.tag);
if (action === 'retag') npm('dist-tag', 'add', `${manifest.name}@${version}`, target.tag);
