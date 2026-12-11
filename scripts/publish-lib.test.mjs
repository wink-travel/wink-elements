import { describe, expect, it } from 'vitest';
import { decidePublish } from './publish-lib.mjs';

describe('decidePublish', () => {
  it.each([
    ['staging', '1.1.0-rc.7', null, '1.0.4', 'publish'],
    ['staging', '1.1.0-rc.7', 'sha512-same', '1.0.4', 'skip'],
    ['staging', '1.1.0-rc.7', 'sha512-other', '1.0.4', 'fail'],
    ['production', '1.1.0', null, '1.0.4', 'publish'],
    ['production', '1.0.10', null, '1.0.9', 'publish'],
    ['production', '1.0.9', null, '1.0.10', 'fail'],
    ['production', '1.0.5', 'sha512-same', '1.1.0', 'retag'],
    ['production', '1.1.0', 'sha512-other', '1.1.0', 'fail'],
  ])('%s %s with registry %s and latest %s: %s', (environment, version, registry, latest, action) => {
    const published = { integrity: registry, latest };
    expect(decidePublish({ environment, version, integrity: 'sha512-same', published }).action).toBe(action);
  });

  it('says to build again when another build took the version', () => {
    const published = { integrity: 'sha512-other', latest: '1.1.0' };
    const result = decidePublish({ environment: 'production', version: '1.1.0', integrity: 'sha512-same', published });
    expect(result.reason).toMatch(/build again/);
  });

  it('refuses a release with nothing to release', () => {
    const published = { integrity: null, latest: '1.0.4' };
    const result = decidePublish({ environment: 'production', version: null, integrity: null, published });
    expect(result).toMatchObject({ action: 'fail', reason: expect.stringMatching(/nothing to release/) });
  });
});
