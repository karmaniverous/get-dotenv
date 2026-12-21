import { describe, expect, it } from 'vitest';

import { canLoginInteractively, isCiEnv } from './interactive';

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
    [true, {}, true],
    [true, { CI: 'true' }, false],
    [false, {}, false],
    [undefined, {}, false],
  ])('isTTY=%j env=%j can log in: %j', (isTTY, env, expected) => {
    expect(
      canLoginInteractively(isTTY === undefined ? {} : { isTTY }, env),
    ).toBe(expected);
  });
});
