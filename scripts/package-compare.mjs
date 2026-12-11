import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

function filesIn(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => relative(dir, join(entry.parentPath ?? entry.path, entry.name)).split(sep).join('/'));
}

function content(dir, path) {
  const file = join(dir, path);
  if (!existsSync(file)) return null;
  if (path !== 'package.json') return readFileSync(file, 'base64');
  const { version: _ignored, ...rest } = JSON.parse(readFileSync(file, 'utf8'));
  return JSON.stringify(rest);
}

// The files that differ between two unpacked packages, ignoring the version in package.json.
export function packageDifferences(rcDir, releaseDir) {
  const paths = new Set([...filesIn(rcDir), ...filesIn(releaseDir)]);
  return [...paths].filter((path) => content(rcDir, path) !== content(releaseDir, path)).sort();
}
