// Build step: `node scripts/pack.mjs <buildNumber>`, after `npm run build`. Packs that one dist/ as
// the release candidate and as the release, and writes target/delivery/delivery-bundle.tgz.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { commitsSince } from './git-commits.mjs';
import { packageDifferences } from './package-compare.mjs';
import { buildVersions, latestReleaseTag } from './release-lib.mjs';

const DEPLOY_SCRIPTS = ['publish.mjs', 'publish-lib.mjs', 'recordRelease.bash'];
const VERSIONED = ['package.json', 'package-lock.json'];

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).trim();

function packAs(version, destination) {
  run('npm', ['version', version, '--no-git-tag-version', '--allow-same-version', '--ignore-scripts']);
  const [{ filename }] = JSON.parse(run('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', staging]));
  renameSync(join(staging, filename), destination);
}

function unpack(tarball) {
  const dir = mkdtempSync(join(tmpdir(), 'unpacked-'));
  run('tar', ['-xzf', tarball, '-C', dir]);
  return join(dir, 'package');
}

const [buildNumber = ''] = process.argv.slice(2);
const tags = run('git', ['tag', '--list']).split('\n');
const latestTag = latestReleaseTag(tags);
const { rcVersion, version } = buildVersions(latestTag, commitsSince(latestTag), buildNumber);

const output = resolve('target/delivery');
const staging = join(output, 'bundle');
rmSync(output, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });

const originals = VERSIONED.map((path) => [path, readFileSync(path)]);
try {
  packAs(rcVersion, join(staging, 'rc.tgz'));
  if (version) packAs(version, join(staging, 'release.tgz'));
} finally {
  originals.forEach(([path, bytes]) => writeFileSync(path, bytes));
}

if (version) {
  const different = packageDifferences(unpack(join(staging, 'rc.tgz')), unpack(join(staging, 'release.tgz')));
  if (different.length) {
    console.error(`ERROR: the candidate and the release differ in: ${different.join(', ')}`);
    process.exit(1);
  }
}

const { name } = JSON.parse(readFileSync('package.json', 'utf8'));
const manifest = { name, sha: run('git', ['rev-parse', 'HEAD']), rcVersion, version };
writeFileSync(join(staging, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
DEPLOY_SCRIPTS.forEach((script) => copyFileSync(join('scripts', script), join(staging, script)));
run('tar', ['-czf', join(output, 'delivery-bundle.tgz'), '-C', staging, '.']);
console.log(JSON.stringify(manifest));
