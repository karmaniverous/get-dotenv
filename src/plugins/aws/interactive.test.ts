import { describe, expect, it } from 'vitest';

import { isCiEnv, loginBlocker } from './interactive';

describe('interactive login check (#102)', () => {
  it.each([
    [undefined, false],
    ['', false],
    ['0', false],
    ['false', false],
    [' FALSE ', false],
    ['true', true],
    ['1', true],
    ['github', true],
  ])('CI=%j is a CI run: %j', (ci, expected) => {
    expect(isCiEnv(ci === undefined ? {} : { CI: ci })).toBe(expected);
  });

  it.each([
    [true, {}, undefined],
    [true, { CI: 'true' }, 'CI is set'],
    [false, { CI: 'true' }, 'CI is set'],
    [false, {}, 'stdin is not a TTY'],
    [undefined, {}, 'stdin is not a TTY'],
  ])('isTTY=%j env=%j blocks the login: %j', (isTTY, env, expected) => {
    expect(loginBlocker(isTTY === undefined ? {} : { isTTY }, env)).toBe(
      expected,
    );
  });
});
