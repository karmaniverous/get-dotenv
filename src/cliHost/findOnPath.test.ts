/**
 * #111: the Windows `PATH` search behind the default shell.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { isOnWindowsPath, windowsPathEntries } from './findOnPath';

describe('windowsPathEntries (#111)', () => {
  it.each([
    ['PATH', 'C:\\a;C:\\b', ['C:\\a', 'C:\\b']],
    ['Path', 'C:\\a', ['C:\\a']],
    [
      'path',
      ' C:\\a ;;"C:\\Program Files\\b";',
      ['C:\\a', 'C:\\Program Files\\b'],
    ],
  ])('reads %s', (key, value, expected) => {
    expect(windowsPathEntries({ [key]: value })).toEqual(expected);
  });

  it('is empty with no PATH, or an unset one', () => {
    expect(windowsPathEntries({})).toEqual([]);
    expect(windowsPathEntries({ PATH: undefined })).toEqual([]);
  });
});

describe('isOnWindowsPath (#111)', () => {
  it('checks each entry, in order, for the file', () => {
    const seen: string[] = [];
    const found = isOnWindowsPath('pwsh.exe', { Path: 'a;b;c' }, (file) => {
      seen.push(file);
      return file === path.join('b', 'pwsh.exe');
    });
    expect(found).toBe(true);
    expect(seen).toEqual([
      path.join('a', 'pwsh.exe'),
      path.join('b', 'pwsh.exe'),
    ]);
    expect(isOnWindowsPath('pwsh.exe', { Path: 'a' }, () => false)).toBe(false);
  });

  const root = mkdtempSync(path.join(tmpdir(), 'gdv-111-'));
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('finds a real file, but not a directory of that name', () => {
    const withFile = path.join(root, 'file');
    const withDir = path.join(root, 'dir');
    mkdirSync(withFile);
    mkdirSync(path.join(withDir, 'pwsh.exe'), { recursive: true });
    writeFileSync(path.join(withFile, 'pwsh.exe'), '');
    expect(isOnWindowsPath('pwsh.exe', { PATH: withFile })).toBe(true);
    expect(isOnWindowsPath('pwsh.exe', { PATH: withDir })).toBe(false);
    expect(isOnWindowsPath('pwsh.exe', { PATH: path.join(root, 'none') })).toBe(
      false,
    );
  });
});
