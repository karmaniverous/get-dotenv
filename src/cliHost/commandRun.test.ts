import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { renderForSpawn, resolveRun, writtenCommand } from './commandRun';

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
    const shell = pathToFileURL('/bin/bash');
    expect(renderForSpawn('echo {{env.V}}', data, shell)).toBe(`echo '"v"'`);
  });
});
