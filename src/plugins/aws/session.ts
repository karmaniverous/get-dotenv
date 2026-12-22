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

/** An established session, its inputs, and the pre-session values of the keys it set. */
interface Session {
  out: AwsContext;
  before: ProcessEnv;
  /** The config it was resolved with (config, `aws` flags, overrides). */
  cfg: AwsPluginConfig;
}

/** The session established for each invocation, keyed by its context. */
const sessions = new WeakMap<GetDotenvCliCtx, Session>();

/**
 * Write `entries` to `process.env`: a string sets the key, `undefined`
 * removes it.
 *
 * @param entries - The entries to write.
 */
const writeEnv = (entries: ProcessEnv): void => {
  for (const [k, v] of Object.entries(entries)) {
    if (v === undefined) Reflect.deleteProperty(process.env, k);
    else process.env[k] = v;
  }
};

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
 * With `refresh` (#102), a known session is resolved again (for example to
 * replace expired role credentials) from the same inputs it was resolved
 * with, `refresh`'s values over them, starting from the environment as it
 * was before the session; the new session is applied and kept. Without a
 * known session, `refresh` changes nothing: `cfg` is used. While a refresh
 * runs, `process.env` holds the pre-session values, and two overlapping
 * refreshes of one invocation are not supported.
 *
 * @param ctx - The invocation's host context.
 * @param cfg - Plugin config with this invocation's `aws` flags applied.
 * @param refresh - Overrides for resolving a known session again.
 * @returns The session.
 *
 * @internal
 */
export async function establishAwsSession(
  ctx: GetDotenvCliCtx,
  cfg: AwsPluginConfig,
  refresh?: Partial<AwsPluginConfig>,
): Promise<AwsContext> {
  const known = sessions.get(ctx);
  if (known && !refresh) return known.out;
  const inputs = known ? { ...known.cfg, ...refresh } : cfg;
  // A refresh starts from the environment as it was before the session.
  if (known) writeEnv(known.before);
  let out: AwsContext;
  try {
    out = await resolveAwsContext({ dotenv: ctx.dotenv, cfg: inputs });
  } catch (e) {
    // Leave the known session in place.
    if (known) applyAwsContext(known.out, ctx, true);
    throw e;
  }
  // Each key the session sets or removes, as it was (absent stays absent);
  // a refresh restored them above, so these are the pre-session values.
  const before: ProcessEnv = Object.fromEntries(
    Object.keys(awsSessionEnv(out, process.env)).map((k) => [
      k,
      process.env[k],
    ]),
  );
  applyAwsContext(out, ctx, true);
  sessions.set(ctx, { out, before, cfg: inputs });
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
