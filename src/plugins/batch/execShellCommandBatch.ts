/**
 * `execShellCommandBatch`: find the batch's target directories from globs
 * under a root, log the batch header, and list them or run the command in
 * each. Reads the file system and spawns child processes.
 */
import { globby } from 'globby';
import { packageDirectory } from 'package-directory';
import path from 'path';

import { buildSpawnEnv, composeNestedEnv } from '@/src/cliHost';
import { attempt, renderForSpawn } from '@/src/cliHost/commandRun';
import { shouldCapture } from '@/src/cliHost/exec';
import { pkgReader } from '@/src/cliHost/render/pkg';

import {
  type BatchLogger,
  type DirectoryRun,
  runParallel,
  runSequential,
} from './runDirectories';
import type {
  BatchGlobPathsOptions,
  ExecShellCommandBatchOptions,
} from './types';
import { defaultConcurrency } from './types';

const globPaths = async ({
  globs,
  logger,
  pkgCwd,
  rootPath,
}: BatchGlobPathsOptions) => {
  let cwd = process.cwd();

  if (pkgCwd) {
    const pkgDir = await packageDirectory();

    if (!pkgDir) {
      logger.error('No package directory found.');
      process.exit(1);
    }

    cwd = pkgDir;
  }

  const absRootPath = path.posix.join(
    cwd.split(path.sep).join(path.posix.sep),
    rootPath.split(path.sep).join(path.posix.sep),
  );
  const paths = await globby(globs.split(/\s+/), {
    cwd: absRootPath,
    expandDirectories: false,
    onlyDirectories: true,
    absolute: true,
  });

  if (!paths.length) {
    logger.error(`No paths found for globs '${globs}' at '${absRootPath}'.`);
    process.exit(1);
  }

  return { absRootPath, paths };
};

/** Log the batch header: a rule as wide as its widest line, then the lines. */
const logBatchHeader = (logger: BatchLogger, lines: string[]): void => {
  const [title = '', ...rest] = lines;
  logger.info('*'.repeat(Math.max(...lines.map((line) => line.length))));
  logger.info(title);
  logger.info('');
  for (const line of rest) logger.info(line);
};

/**
 * Execute a batch of commands across multiple directories.
 * Discovers targets via globs/rootPath and runs the command in each.
 *
 * Sequential mode stops at the first directory whose command fails; parallel
 * mode runs every directory and reports the failures. With `ignoreErrors`,
 * failures don't stop the batch or fail it.
 *
 * @returns The batch's exit code: the first failure's exit code (in
 *   discovery order), or 0 when every directory succeeded, when listing, or
 *   with `ignoreErrors`.
 */
export const execShellCommandBatch = async ({
  command,
  concurrency,
  getDotenvCliOptions,
  dotenvEnv,
  globs,
  ignoreErrors,
  list,
  logger,
  parallel,
  params,
  pkgCwd,
  rootPath,
  shell,
}: ExecShellCommandBatchOptions): Promise<number> => {
  const capture = shouldCapture(
    (getDotenvCliOptions as { capture?: boolean } | undefined)?.capture,
  );

  // Require a command only when not listing. In list mode, a command is optional.
  if (!command && !list) {
    logger.error(`No command provided. Use --command or --list.`);
    process.exit(1);
  }
  const { absRootPath, paths } = await globPaths({
    globs,
    logger: logger,
    rootPath,
    // exactOptionalPropertyTypes: only include when defined
    ...(pkgCwd !== undefined ? { pkgCwd } : {}),
  });

  const headerTitle = list
    ? 'Listing working directories...'
    : parallel
      ? 'Executing command batch (parallel)...'
      : 'Executing command batch...';
  logger.info('');
  // Prepare a safe label for the header (avoid undefined in template)
  const commandLabel = Array.isArray(command)
    ? command.join(' ')
    : typeof command === 'string' && command.length > 0
      ? command
      : '';
  const headerCommand = list ? `CMD:   (list only)` : `CMD:   ${commandLabel}`;
  logBatchHeader(logger, [
    headerTitle,
    `ROOT:  ${absRootPath}`,
    `GLOBS: ${globs}`,
    headerCommand,
  ]);

  // List mode: no parallelism needed.
  if (list) {
    for (const p of paths) {
      logger.info(`CWD:   ${p}`);
    }
    logger.info('');
    return 0;
  }

  // Narrow command to a non-empty string or array after validation.
  const validCommand: string | string[] | undefined =
    typeof command === 'string' && command.length > 0
      ? command
      : Array.isArray(command) && command.length > 0
        ? command
        : undefined;

  if (!validCommand) {
    logger.error(`No command provided. Use --command or --list.`);
    process.exit(1);
  }

  // Compose the child env once (shared across all paths); each directory
  // renders the command with its own package.json.
  const env = buildSpawnEnv(
    process.env,
    composeNestedEnv(getDotenvCliOptions ?? {}, dotenvEnv ?? {}),
  );
  const run: DirectoryRun = {
    render: (cwd) =>
      attempt(() =>
        renderForSpawn(
          validCommand,
          { pkg: pkgReader(cwd), env, params: params ?? {} },
          shell,
        ),
      ),
    shell,
    env,
    headerCommand,
    ignoreErrors,
    logger,
  };
  const failure = parallel
    ? await runParallel(run, paths, concurrency ?? defaultConcurrency)
    : await runSequential(run, paths, capture);
  if (failure !== undefined) return failure;

  logger.info('');
  return 0;
};
