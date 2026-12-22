/**
 * #102: `establishAwsSession(…, refresh)` resolves again and keeps the
 * values from before the first session for `preSessionEnv`.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { GetDotenvCliCtx } from '@/src/cliHost';

import { establishAwsSession, preSessionEnv } from './session';
import type { AwsContext, AwsPluginConfig } from './types';

/** The next resolutions (an Error rejects), and the config each got. */
const contexts: Array<AwsContext | Error> = [];
const inputs: AwsPluginConfig[] = [];
vi.mock('./service', () => ({
  resolveAwsContext: ({ cfg }: { cfg: AwsPluginConfig }) => {
    inputs.push(cfg);
    const next = contexts.shift() ?? {};
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  },
}));

const KEYS = [
  'AWS_PROFILE',
  'AWS_DEFAULT_PROFILE',
  'AWS_SDK_LOAD_CONFIG',
  'AWS_REGION',
  'AWS_DEFAULT_REGION',
];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

describe('establishAwsSession refresh (#102)', () => {
  afterEach(() => {
    contexts.length = 0;
    inputs.length = 0;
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
    expect(await establishAwsSession(ctx, {}, {})).toEqual({
      profile: 'second',
    });
    expect(process.env.AWS_PROFILE).toBe('second');
    expect(preSessionEnv(ctx, process.env).AWS_PROFILE).toBe('original');
  });

  it('resolves again from the first inputs (the aws flags), refresh values over them', async () => {
    const ctx = { dotenv: {} } as unknown as GetDotenvCliCtx;
    await establishAwsSession(ctx, { profile: 'flag', region: 'r1' });
    await establishAwsSession(ctx, { profile: 'ignored' }, {});
    await establishAwsSession(ctx, {}, { region: 'r2' });
    expect(inputs).toEqual([
      { profile: 'flag', region: 'r1' },
      { profile: 'flag', region: 'r1' },
      { profile: 'flag', region: 'r2' },
    ]);
  });

  it('a refresh with a new region updates AWS_DEFAULT_REGION', async () => {
    Reflect.deleteProperty(process.env, 'AWS_REGION');
    Reflect.deleteProperty(process.env, 'AWS_DEFAULT_REGION');
    const ctx = { dotenv: {} } as unknown as GetDotenvCliCtx;
    contexts.push({ region: 'r1' }, { region: 'r2' });
    await establishAwsSession(ctx, {});
    expect(process.env.AWS_DEFAULT_REGION).toBe('r1');
    await establishAwsSession(ctx, {}, { region: 'r2' });
    expect(process.env.AWS_REGION).toBe('r2');
    expect(process.env.AWS_DEFAULT_REGION).toBe('r2');
    expect(preSessionEnv(ctx, process.env).AWS_DEFAULT_REGION).toBeUndefined();
  });

  it('a failed refresh rethrows and leaves the known session applied', async () => {
    const ctx = { dotenv: {} } as unknown as GetDotenvCliCtx;
    contexts.push({ profile: 'first' }, new Error('boom'));
    await establishAwsSession(ctx, {});
    await expect(establishAwsSession(ctx, {}, {})).rejects.toThrow('boom');
    expect(process.env.AWS_PROFILE).toBe('first');
    expect(await establishAwsSession(ctx, {})).toEqual({ profile: 'first' });
  });

  it('a failed first resolve rethrows and keeps no session', async () => {
    const ctx = { dotenv: {} } as unknown as GetDotenvCliCtx;
    contexts.push(new Error('boom'), { profile: 'later' });
    await expect(establishAwsSession(ctx, {})).rejects.toThrow('boom');
    expect(await establishAwsSession(ctx, {})).toEqual({ profile: 'later' });
  });
});
