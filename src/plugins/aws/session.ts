/**
 * The AWS session of an invocation: established once (resolved, then
 * applied to `process.env` and `ctx.plugins.aws`), with the values the keys
 * it sets had just before, for rendering `{{env.…}}` without the session.
 * Writes `process.env`.
 */
import type { GetDotenvCliCtx } from '@/src/cliHost';
import type { ProcessEnv } from '@/src/core';

import { applyAwsContext, awsSessionEnv } from './common';
import { resolveAwsContext } from './service';
import type { AwsContext, AwsPluginConfig } from './types';

/** An established session and the pre-session values of the keys it set. */
interface Session {
  out: AwsContext;
  before: ProcessEnv;
}

/** The session established for each invocation, keyed by its context. */
const sessions = new WeakMap<GetDotenvCliCtx, Session>();

/**
 * Establish the AWS session of an invocation once: the first caller (the
 * `aws` `preSubcommand` hook for `aws <flags> <child>`, else the
 * `afterResolve` hook) resolves it with `cfg` (config plus the `aws` flags)
 * and applies it to `process.env` and `ctx.plugins.aws`; every later caller
 * of the same invocation gets that session back, so an aws child command
 * keeps the session its parent established (#56).
 *
 * An invocation is one composed context: each run composes a new one.
 *
 * @param ctx - The invocation's host context.
 * @param cfg - Plugin config with this invocation's `aws` flags applied.
 * @returns The session.
 *
 * @internal
 */
export async function establishAwsSession(
  ctx: GetDotenvCliCtx,
  cfg: AwsPluginConfig,
): Promise<AwsContext> {
  const known = sessions.get(ctx);
  if (known) return known.out;
  const out = await resolveAwsContext({ dotenv: ctx.dotenv, cfg });
  // Each key the session sets or removes, as it was (absent stays absent).
  const before: ProcessEnv = Object.fromEntries(
    Object.keys(awsSessionEnv(out, process.env)).map((k) => [
      k,
      process.env[k],
    ]),
  );
  applyAwsContext(out, ctx, true);
  sessions.set(ctx, { out, before });
  return out;
}

/**
 * `env` as it was before the invocation's AWS session: each key the session
 * set or removed back at its recorded value (removed where it was absent).
 * Without a session, `env` unchanged.
 *
 * @param ctx - The invocation's host context.
 * @param env - The environment now (usually `process.env`).
 * @returns A copy of `env`.
 *
 * @internal
 */
export function preSessionEnv(
  ctx: GetDotenvCliCtx,
  env: ProcessEnv,
): ProcessEnv {
  const before = sessions.get(ctx)?.before ?? {};
  const out: ProcessEnv = { ...env };
  for (const [k, v] of Object.entries(before)) {
    if (v === undefined) Reflect.deleteProperty(out, k);
    else out[k] = v;
  }
  return out;
}
