import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  attempt,
  followRootShell,
  renderForSpawn,
  resolveRun,
  writtenCommand,
} from './commandRun';

const scripts = {
  plain: 'echo plain',
  own: { cmd: 'echo own', shell: '/bin/sh' },
  none: { cmd: 'echo none' },
  greet: { cmd: 'echo {{params.who}}', params: ['who'], shell: true },
};

describe('resolveRun (#105)', () => {
  it.each([
    ['plain', '/bin/bash', { command: 'echo plain', shell: '/bin/bash' }],
    ['own', '/bin/bash', { command: 'echo own', shell: '/bin/sh' }],
    ['none', '/bin/bash', { command: 'echo none', shell: false }],
    ['plain', undefined, { command: 'echo plain', shell: false }],
  ])('script %s with preference %s', (input, pref, want) => {
    expect(resolveRun(scripts, input, pref)).toEqual({
      ...want,
      params: {},
      typed: false,
    });
  });

  it.each([
    ['/bin/sh', '/bin/sh'],
    [false, true],
    [undefined, true],
  ])(
    "a script's shell: true follows a named preference %s (D73)",
    (pref, want) => {
      expect(resolveRun(scripts, ['greet', 'bob'], pref).shell).toBe(want);
    },
  );

  it('binds a script argument', () => {
    expect(resolveRun(scripts, ['greet', 'bob'], false)).toEqual({
      command: 'echo {{params.who}}',
      params: { who: 'bob' },
      shell: true,
      typed: false,
    });
  });

  it('keeps a typed command as given', () => {
    expect(resolveRun(scripts, ['echo', 'x'], undefined)).toEqual({
      command: ['echo', 'x'],
      params: {},
      shell: false,
      typed: true,
    });
  });
});

describe('followRootShell (D73)', () => {
  it.each([
    [true, '/bin/sh', '/bin/sh'],
    [true, true, true],
    [true, false, true],
    [true, undefined, true],
    ['pwsh', '/bin/sh', 'pwsh'],
    [false, '/bin/sh', false],
  ] as const)('%s with root %s is %s', (shell, root, want) => {
    expect(followRootShell(shell, root)).toBe(want);
  });
});

describe('writtenCommand', () => {
  it('joins argv and keeps a string', () => {
    expect(writtenCommand(['a', 'b c'])).toBe('a b c');
    expect(writtenCommand('a  b')).toBe('a  b');
  });
});

describe('renderForSpawn (#105)', () => {
  const data = { env: { V: '"v"' } };

  it('unquotes typed argv arguments with the shell off, not values or the file', () => {
    expect(renderForSpawn(["'node'", '"a"', '{{env.V}}'], data, false)).toEqual(
      ["'node'", 'a', '"v"'],
    );
  });

  it('leaves argv alone for a shell', () => {
    expect(renderForSpawn(['echo', '"a"'], data, '/bin/bash')).toEqual([
      'echo',
      '"a"',
    ]);
  });

  it('reads a URL shell as its file path', () => {
    // A cmd.exe path: the OS default shell would quote the value otherwise.
    const shell = pathToFileURL(path.resolve('cmd.exe'));
    expect(renderForSpawn('echo {{env.V}}', data, shell)).toBe(
      String.raw`echo ^"\^"v\^"^"`,
    );
  });
});

describe('attempt (#105)', () => {
  it('returns the value', () => {
    expect(attempt(() => 1)).toEqual({ ok: true, value: 1 });
  });

  it('turns a usage or render error into its message', () => {
    expect(attempt(() => resolveRun(scripts, 'greet', false))).toEqual({
      ok: false,
      message: expect.stringContaining('Usage: greet <who>') as string,
    });
    expect(
      attempt(() => renderForSpawn('echo {{env.NOPE}}', { env: {} }, false)),
    ).toEqual({
      ok: false,
      message: expect.stringContaining('cannot render {{env.NOPE}}') as string,
    });
  });

  it('throws any other error', () => {
    expect(() =>
      attempt(() => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
  });
});
