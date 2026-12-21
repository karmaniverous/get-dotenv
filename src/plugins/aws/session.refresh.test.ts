/**
 * #102: `establishAwsSession(…, refresh)` resolves again and keeps the
 * values from before the first session for `preSessionEnv`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GetDotenvCliCtx } from '@/src/cliHost';

import { establishAwsSession, preSessionEnv } from './session';
import type { AwsContext } from './types';

const contexts: AwsContext[] = [];
vi.mock('./service', () => ({
  resolveAwsContext: () => Promise.resolve(contexts.shift() ?? {}),
}));

const KEYS = ['AWS_PROFILE', 'AWS_DEFAULT_PROFILE', 'AWS_SDK_LOAD_CONFIG'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

describe('establishAwsSession refresh (#102)', () => {
  afterEach(() => {
    for (const k of KEYS)
      if (saved[k] === undefined) Reflect.deleteProperty(process.env, k);
      else process.env[k] = saved[k];
  });

  it('re-resolves, applies the new session and keeps the first pre-session values', async () => {
    process.env.AWS_PROFILE = 'original';
    const ctx = { dotenv: {} } as unknown as GetDotenvCliCtx;
    contexts.push({ profile: 'first' }, { profile: 'second' });

    expect(await establishAwsSession(ctx, {})).toEqual({ profile: 'first' });
    expect(await establishAwsSession(ctx, {})).toEqual({ profile: 'first' });
    expect(await establishAwsSession(ctx, {}, true)).toEqual({
      profile: 'second',
    });
    expect(process.env.AWS_PROFILE).toBe('second');
    expect(preSessionEnv(ctx, process.env).AWS_PROFILE).toBe('original');
  });
});
