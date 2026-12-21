/**
 * `ensureAwsSession`: the public way for a plugin mounted beside the `aws`
 * plugin to get the invocation's AWS session (#102). Writes `process.env`.
 */
import type { CommandUnknownOpts } from '@commander-js/extra-typings';

import {
  GetDotenvCli,
  type GetDotenvCliPublic,
  getRootCommand,
} from '@/src/cliHost';
import type { ProcessEnv } from '@/src/core';

import type { AwsPlugin } from '.';
import { awsSessionEnv } from './common';
import { parsedHelpTarget } from './helpTarget';
import { establishAwsSession } from './session';
import type { AwsContext, AwsPluginConfig } from './types';

/**
 * The `aws` plugin instance mounted in each host, keyed by its root command.
 * A host that mounts two `awsPlugin()` instances keeps the one set up last.
 */
const mounted = new WeakMap<CommandUnknownOpts, AwsPlugin>();

/**
 * Record that `plugin` is mounted in the host of `mount`, so that
 * {@link ensureAwsSession} finds it by identity, whatever its mount name.
 *
 * @param mount - The `aws` plugin's own mount.
 * @param plugin - The AWS plugin instance.
 *
 * @internal
 */
export function registerAwsPlugin(
  mount: GetDotenvCliPublic,
  plugin: AwsPlugin,
): void {
  mounted.set(getRootCommand(mount), plugin);
}

/**
 * An AWS session made available to a sibling plugin by
 * {@link ensureAwsSession}.
 *
 * @public
 */
export interface EnsuredAwsSession {
  /** The resolved profile, region and credentials. */
  context: AwsContext;
  /**
   * The environment entries the session sets (a string) or removes
   * (`undefined`), to layer onto an explicit spawn env. `process.env`
   * already has them.
   */
  env: ProcessEnv;
}

/** The context without its credentials (a profile-mode description). */
const withoutCredentials = ({
  credentials: _credentials,
  ...rest
}: AwsContext): AwsContext => rest;

/**
 * How {@link ensureAwsSession} establishes and returns the session (#102).
 *
 * @public
 */
export interface EnsureAwsSessionOptions {
  /**
   * Plugin config values that beat the `plugins.aws` config for the call
   * that establishes the session (or refreshes it); ignored when the
   * session is already established and `refresh` is not set.
   */
  overrides?: Partial<AwsPluginConfig> | undefined;
  /**
   * Resolve the session again even when the invocation already has one,
   * then apply it and keep it as the invocation's session. Use it before
   * restarting a long-running child: exported role credentials expire.
   * The session is resolved from the same inputs as before (config, the
   * invocation's `aws` flags, the overrides of the call that established
   * it or of earlier refreshes), with `overrides` over
   * them, starting from the environment as it was before the session.
   */
  refresh?: boolean | undefined;
  /**
   * The shape of the returned `env`. `'credentials'` (default): the
   * session's entries as applied to `process.env` (exported keys when
   * credentials were resolved). `'profile'`: when the session has a
   * profile, `AWS_PROFILE`, `AWS_DEFAULT_PROFILE` and `AWS_SDK_LOAD_CONFIG=1`
   * with the static keys removed, so a child's SDK refreshes credentials
   * from the profile (the SSO cache) itself. Without a profile it is the
   * same as `'credentials'`. `process.env` is unchanged by this choice.
   */
  prefer?: 'credentials' | 'profile' | undefined;
}

/**
 * Get the AWS session of the current invocation from any command of a host
 * that mounts the `aws` plugin, for example the action of a plugin mounted
 * beside it that starts AWS-dependent processes (#102).
 *
 * - Finds the host's `aws` plugin by identity, so a mount renamed with
 *   `use(awsPlugin(), { ns })` still works. Without one, returns
 *   `undefined`.
 * - Resolves with the plugin's `plugins.aws` config, `overrides` over it
 *   (for example `{ strategy: 'none' }` to resolve only the region).
 * - Establishes the session once per invocation: when the `aws` plugin's
 *   own hooks (or an earlier call) already established it, that session is
 *   returned and `overrides` are not applied, unless `refresh`.
 * - `prefer: 'profile'` returns a profile-mode `env` for children
 *   that should refresh credentials themselves.
 * - Applies the session to `process.env` and `ctx.plugins.aws`, exactly as
 *   the `aws` command does.
 * - Never throws for missing credentials: `context.credentials` is then
 *   absent and the caller decides.
 *
 * - Returns `undefined`, resolving nothing, when the parse in progress
 *   renders help (so a `preSubcommand` hook never starts an SSO login for
 *   `<cli> dev <child> -h`).
 *
 * Call it after the host has resolved its context: from an action, an
 * `afterResolve` hook, or a `preSubcommand` hook.
 *
 * @param cli - Any command of the host (typically the caller's own mount or
 *   `thisCommand` of its action).
 * @param options - `overrides`, `refresh` and `prefer`; see
 *   {@link EnsureAwsSessionOptions}.
 * @returns The session, or `undefined` when the host mounts no `aws` plugin
 *   or help is being rendered.
 *
 * @example
 * ```ts
 * import { ensureAwsSession } from '\@karmaniverous/get-dotenv/plugins/aws';
 *
 * cli.action(async () => {
 *   const session = await ensureAwsSession(cli);
 *   const env = { ...process.env, ...session?.env };
 *   // spawn an AWS-dependent child with env
 * });
 * ```
 *
 * @public
 */
export async function ensureAwsSession(
  cli: CommandUnknownOpts,
  { overrides, refresh, prefer }: EnsureAwsSessionOptions = {},
): Promise<EnsuredAwsSession | undefined> {
  const root = getRootCommand(cli);
  const plugin = mounted.get(root);
  if (!plugin) return undefined;
  if (!(root instanceof GetDotenvCli))
    throw new Error(
      'ensureAwsSession: the root command is not a GetDotenvCli host.',
    );
  if (parsedHelpTarget(root)) return undefined;
  const host = root as unknown as GetDotenvCliPublic;
  const context = await establishAwsSession(
    host.getCtx(),
    { ...plugin.readConfig(host), ...overrides },
    refresh ? { ...overrides } : undefined,
  );
  // prefer 'profile': the same session, described by its profile only.
  const shape =
    prefer === 'profile' && context.profile !== undefined
      ? withoutCredentials(context)
      : context;
  return { context, env: awsSessionEnv(shape, process.env) };
}
