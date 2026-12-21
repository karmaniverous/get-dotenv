/**
 * #104: `pkg` is the nearest package.json at or above the run directory,
 * read on first use and once (Decisions 50 and 64).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { pkgReader } from './pkg';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gd-pkg-'));
const write = (rel: string, text: string) => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return path.dirname(file);
};
afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('pkgReader', () => {
  const repo = write('repo/package.json', '{"name":"repo","version":"1.0.0"}');
  const service = write(
    'repo/packages/service/package.json',
    '{"name":"service","version":"2.0.0"}',
  );
  const nested = path.join(repo, 'src', 'deep');
  fs.mkdirSync(nested, { recursive: true });

  it.each([
    ['the directory itself', repo, '1.0.0'],
    ['a subfolder with its own package.json', service, '2.0.0'],
    ['a subfolder without one (the repo root)', nested, '1.0.0'],
  ])('reads %s', (_, cwd, version) => {
    expect(pkgReader(cwd)()).toMatchObject({ version });
  });

  it('reads nothing until called, then once', () => {
    const dir = write('once/package.json', '{"version":"1"}');
    const read = pkgReader(dir);
    fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"2"}');
    expect(read()).toEqual({ version: '2' });
    fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"3"}');
    expect(read()).toEqual({ version: '2' });
  });

  it('returns undefined above every package.json', () => {
    expect(pkgReader(path.parse(root).root)()).toBeUndefined();
  });

  it.each(['[]', '"x"', 'null'])(
    'refuses a package.json holding %s',
    (text) => {
      const dir = write(`bad${String(text.length)}/package.json`, text);
      expect(() => pkgReader(dir)()).toThrow('is not a JSON object');
    },
  );

  it('throws the same error on every call when the file is not JSON', () => {
    const read = pkgReader(write('broken/package.json', '{'));
    expect(read).toThrow(/broken.package\.json: it is not valid JSON$/);
    expect(read).toThrow(/broken.package\.json: it is not valid JSON$/);
  });

  it('reads a package.json that starts with a byte order mark', () => {
    const dir = write('bom/package.json', '\uFEFF{"version":"1"}');
    expect(pkgReader(dir)()).toEqual({ version: '1' });
  });
});
