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

/**
 * Get the AWS session of the current invocation from any command of a host
 * that mounts the `aws` plugin, for example the action of a plugin mounted
 * beside it that starts AWS-dependent processes (#102).
 *
 * - Finds the host's `aws` plugin by identity, so a mount renamed with
 *   `use(awsPlugin(), { ns })` still works. Without one, returns
 *   `undefined`.
 * - Resolves with the plugin's `plugins.aws` config, `overrides` over it
 *   (for example `{ loginOnDemand: false }` in a non-interactive run).
 * - Establishes the session once per invocation: when the `aws` plugin's
 *   own hooks (or an earlier call) already established it, that session is
 *   returned and `overrides` are not applied.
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
 * @param overrides - Plugin config values that beat the `plugins.aws`
 *   config for this call.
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
  overrides?: Partial<AwsPluginConfig>,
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
  const context = await establishAwsSession(host.getCtx(), {
    ...plugin.readConfig(host),
    ...overrides,
  });
  return { context, env: awsSessionEnv(context, process.env) };
}
