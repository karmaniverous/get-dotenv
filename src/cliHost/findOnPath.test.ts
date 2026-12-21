/**
 * #111: the Windows `PATH` search behind the default shell, and the test
 * support that keeps Windows PowerShell 5.1 as the default.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { windowsPowerShellEnv } from '@/test/support/windowsPowerShell';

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

describe('windowsPowerShellEnv (test support, #111)', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'gdv-111-ps-'));
  const withPwsh = path.join(root, 'with');
  const other = path.join(root, 'other');
  mkdirSync(withPwsh);
  mkdirSync(other);
  writeFileSync(path.join(withPwsh, 'pwsh.exe'), '');
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const withPlatform = (platform: NodeJS.Platform, run: () => void): void => {
    const original = process.platform;
    Object.defineProperty(process, 'platform', { value: platform });
    try {
      run();
    } finally {
      Object.defineProperty(process, 'platform', { value: original });
    }
  };

  it('on Windows drops the PATH entries holding pwsh.exe, whatever the key case', () => {
    withPlatform('win32', () => {
      const env = { Path: `${withPwsh};${other}`, X: '1' };
      expect(windowsPowerShellEnv(env)).toEqual({ Path: other, X: '1' });
      // A copy: the input is unchanged.
      expect(env.Path).toBe(`${withPwsh};${other}`);
      expect(windowsPowerShellEnv({ X: '1' })).toEqual({ X: '1' });
    });
  });

  it('elsewhere returns a plain copy', () => {
    withPlatform('linux', () => {
      const env = { PATH: `${withPwsh};${other}` };
      const next = windowsPowerShellEnv(env);
      expect(next).toEqual(env);
      expect(next).not.toBe(env);
    });
  });
});
