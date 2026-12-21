/**
 * The one runner for every `batch` form: reads the merged options, looks the
 * command up (script or typed), and runs it in each matched directory with
 * per-directory rendering. Spawns child processes and sets the exit code;
 * with no command it exits the process with code 1.
 */
import type { CommandUnknownOpts } from '@commander-js/extra-typings';

import {
  type GetDotenvCliOptions,
  type GetDotenvCliPublic,
  readMergedOptions,
} from '@/src/cliHost';
import { attempt, followRootShell, resolveRun } from '@/src/cliHost/commandRun';
import { propagateExitCode } from '@/src/cliHost/exitCode';

import type { BatchPlugin } from '.';
import { execShellCommandBatch } from './execShellCommandBatch';
import type {
  BatchParentInvokerFlags,
  BatchPluginConfig,
  BatchPluginOptions,
} from './types';

/** One batch invocation, from `batch`'s own action or its `cmd` subcommand. */
export interface BatchRequest {
  /** Positional tokens. */
  positionals: string[];
  /** `batch`'s own flags. */
  flags: BatchParentInvokerFlags;
  /**
   * `batch`: with `--list`, positionals are extra globs. `cmd`: positionals
   * are always the command.
   */
  form: 'batch' | 'cmd';
}

/**
 * Run a batch invocation: the one code path for every form
 * (`batch [command...]`, `batch -c`, `batch -l`, `batch cmd [command...]`). Every
 * form gets the merged options bag (so `--capture` and nested composition
 * apply) and exits with the batch's exit code.
 *
 * Precedence: `--list` runs nothing; positionals beat `--command`. Scripts
 * and shell come from plugin options, then plugin config, then the root
 * options.
 *
 * @param plugin - The batch plugin (for its config).
 * @param cli - The batch mount.
 * @param pluginOpts - The batch plugin's factory options.
 * @param thisCommand - The command whose action runs.
 * @param request - Positionals, flags and form.
 */
export const runBatch = async (
  plugin: BatchPlugin,
  cli: GetDotenvCliPublic,
  pluginOpts: BatchPluginOptions,
  thisCommand: CommandUnknownOpts,
  { positionals, flags, form }: BatchRequest,
): Promise<void> => {
  const merged = readMergedOptions(thisCommand);
  const { logger } = merged;
  const cfg = plugin.readConfig<BatchPluginConfig>(cli);
  const scripts = pluginOpts.scripts ?? cfg.scripts ?? merged.scripts;
  // A plugin `shell: true` follows the root shell (D73).
  const shell = followRootShell(
    pluginOpts.shell ?? cfg.shell ?? merged.shell ?? false,
    merged.shell,
  );
  const base = batchSettings(merged, cfg, flags);
  const globs =
    typeof flags.globs === 'string' ? flags.globs : (cfg.globs ?? '*');

  // `batch cmd x` always runs x; `batch -l x` lists with x as extra globs.
  if (flags.list && !(form === 'cmd' && positionals.length > 0)) {
    const extra = form === 'batch' ? positionals.join(' ').trim() : '';
    propagateExitCode(
      await execShellCommandBatch({
        ...base,
        globs: extra ? `${globs} ${extra}` : globs,
        list: true,
        shell,
      }),
    );
    return;
  }

  // Positionals beat --command; a usage error fails the whole batch.
  const input =
    positionals.length > 0
      ? positionals
      : typeof flags.command === 'string'
        ? flags.command
        : undefined;
  if (input === undefined) {
    logger.error('No command provided. Use --command or --list.');
    process.exit(1);
  }
  const found = attempt(() => resolveRun(scripts, input, shell, merged.shell));
  if (!found.ok) {
    logger.error(found.message);
    propagateExitCode(1);
    return;
  }
  const run = found.value;
  // The command as written (argv stays argv); each directory renders it.
  const command = {
    command: typeof run.command === 'string' ? run.command : [...run.command],
    params: run.params,
    shell: run.shell,
  };
  propagateExitCode(
    await execShellCommandBatch({
      ...base,
      ...command,
      dotenvEnv: cli.getCtx().dotenv,
      globs,
      list: false,
    }),
  );
};

/**
 * The batch settings every form shares: `batch`'s flags over the plugin
 * config, with the merged options bag and its logger.
 */
const batchSettings = (
  merged: GetDotenvCliOptions,
  cfg: BatchPluginConfig,
  flags: BatchParentInvokerFlags,
) => {
  const concurrency =
    typeof flags.concurrency === 'number' ? flags.concurrency : cfg.concurrency;
  const pkgCwd = flags.pkgCwd ?? Boolean(cfg.pkgCwd);
  return {
    ...(concurrency !== undefined ? { concurrency } : {}),
    getDotenvCliOptions: merged,
    ignoreErrors: Boolean(flags.ignoreErrors),
    logger: merged.logger,
    parallel: flags.parallel ?? Boolean(cfg.parallel),
    ...(pkgCwd ? { pkgCwd } : {}),
    rootPath:
      typeof flags.rootPath === 'string'
        ? flags.rootPath
        : (cfg.rootPath ?? './'),
  };
};
