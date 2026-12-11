// What a deployment does with its package. Pure: publish.mjs does the registry I/O.

const parts = (version) => version.split('-')[0].split('.').map(Number);

function isLower(a, b) {
  const [x, y] = [parts(a), parts(b)];
  const index = x.findIndex((part, i) => part !== y[i]);
  return index !== -1 && x[index] < y[index];
}

const result = (action, reason) => ({ action, reason });

// The highest X.Y.Z among the registry's versions; candidates do not count.
export function highestRelease(versions) {
  return versions
    .filter((version) => /^\d+\.\d+\.\d+$/.test(version))
    .reduce((highest, version) => (isLower(highest, version) ? version : highest), '0.0.0');
}

// `published.integrity` is the registry's for `version`, null when that version does not exist.
export function decidePublish({ environment, version, integrity, published }) {
  if (!version) return result('fail', 'nothing to release: no releasable commit since the last release');
  const production = environment === 'production';
  if (published.integrity === null) {
    // `highest`, not only `latest`: after a rollback, latest is below releases that already exist.
    const newest = published.highest ?? published.latest;
    if (production && isLower(version, newest)) {
      return result('fail', `${version} is lower than ${newest}, already released; latest only moves back by redeploying a published release`);
    }
    return result('publish', `${version} is not on npm yet`);
  }
  if (published.integrity !== integrity) {
    return result('fail', `${version} is already on npm from another build; build again after that release is recorded`);
  }
  return production
    ? result('retag', `${version} is already on npm; pointing latest at it`)
    : result('skip', `${version} is already on npm`);
}
