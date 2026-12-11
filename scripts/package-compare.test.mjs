// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { packageDifferences } from './package-compare.mjs';

const root = mkdtempSync(join(tmpdir(), 'compare-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const base = {
  'package.json': JSON.stringify({ name: 'x', version: '1.1.0-rc.1', main: 'dist/index.js' }),
  'dist/index.js': 'export const a = 1;',
};
const packageWith = (files) => {
  const dir = mkdtempSync(join(root, 'pkg-'));
  Object.entries({ ...base, ...files }).forEach(([path, content]) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  });
  return dir;
};
const manifest = (changes) => JSON.stringify({ ...JSON.parse(base['package.json']), ...changes });

describe('packageDifferences', () => {
  const a = packageWith({});

  it('ignores a different version', () => {
    expect(packageDifferences(a, packageWith({ 'package.json': manifest({ version: '1.1.0' }) }))).toEqual([]);
  });
  it('reports a changed file', () => {
    expect(packageDifferences(a, packageWith({ 'dist/index.js': 'export const a = 2;' }))).toEqual(['dist/index.js']);
  });
  it('reports a file present on one side only', () => {
    const extra = packageWith({ 'dist/extra.js': '' });
    expect(packageDifferences(a, extra)).toEqual(['dist/extra.js']);
    expect(packageDifferences(extra, a)).toEqual(['dist/extra.js']);
  });
  it('reports any other package.json change', () => {
    expect(packageDifferences(a, packageWith({ 'package.json': manifest({ main: 'other.js' }) }))).toEqual(['package.json']);
  });
});
