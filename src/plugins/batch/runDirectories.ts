/**
 * Running a batch command in each target directory: sequentially (stopping
 * at the first failure) or in a bounded parallel pool (buffering output and
 * reporting failures). Each directory renders its own command first; a
 * render error fails that directory with exit code 1. Spawns child
 * processes.
 */
import type { buildSpawnEnv } from '@/src/cliHost';
import { runCommand, runCommandResult } from '@/src/cliHost';
import type { Attempt } from '@/src/cliHost/commandRun';

import type { ExecShellCommandBatchOptions } from './types';

/** Result of a single parallel directory execution. */
export interface ParallelResult {
  /** The run directory. */
  dirPath: string;
  /** The command's exit code (1 when it could not be rendered or run). */
  exitCode: number;
  /** Captured stdout. */
  stdout: string;
  /** Captured stderr. */
  stderr: string;
  /** Why the command could not be run, when it threw. */
  error?: unknown;
  /** Why the command could not be rendered in this directory. */
  renderError?: string;
}

/** The batch's logger. */
export type BatchLogger = ExecShellCommandBatchOptions['logger'];

/**
 * What every directory run needs: the command rendered for a directory, its
 * shell and the child env.
 */
export interface DirectoryRun {
  /**
   * The command rendered for a run directory, for `runCommand` with
   * `verbatimArgs`, or why it can't be rendered there.
   */
  render: (cwd: string) => Attempt<string | string[]>;
  /** The effective shell. */
  shell: ExecShellCommandBatchOptions['shell'];
  /** The child env, the same for every directory. */
  env: ReturnType<typeof buildSpawnEnv>;
  /** The `CMD:` line: the command as written. */
  headerCommand: string;
  /** Whether a failed directory doesn't stop or fail the batch. */
  ignoreErrors: boolean | undefined;
  /** The batch's logger. */
  logger: BatchLogger;
}

/** Log the header of one directory's run. */
const logDirectoryHeader = (
  logger: BatchLogger,
  dirPath: string,
  headerCommand: string,
): void => {
  const pathLabel = `CWD:   ${dirPath}`;
  logger.info('');
  logger.info('*'.repeat(pathLabel.length));
  logger.info(pathLabel);
  logger.info(headerCommand);
};

/** Write captured output, ending it with a newline. */
const writeCaptured = (stream: NodeJS.WriteStream, text: string): void => {
  if (text) stream.write(text + (text.endsWith('\n') ? '' : '\n'));
};

/**
 * Render and run the command in one directory, buffering its output. A
 * render error or a command that can't be run is a failure with exit code 1.
 */
const runIn = async (
  run: DirectoryRun,
  dirPath: string,
): Promise<ParallelResult> => {
  const rendered = run.render(dirPath);
  if (!rendered.ok)
    return {
      dirPath,
      exitCode: 1,
      stdout: '',
      stderr: '',
      renderError: rendered.message,
    };
  try {
    const res = await runCommandResult(rendered.value, run.shell, {
      cwd: dirPath,
      env: run.env,
      verbatimArgs: true,
    });
    return { dirPath, ...res };
  } catch (err) {
    return {
      dirPath,
      exitCode: 1,
      stdout: '',
      stderr: String(err),
      error: err,
    };
  }
};

/**
 * Run the command in every directory with at most `limit` at once, each
 * result in its directory's slot (discovery order).
 */
const runPool = async (
  run: DirectoryRun,
  paths: string[],
  limit: number,
): Promise<ParallelResult[]> => {
  const results: ParallelResult[] = [];

  // Simple semaphore-based concurrency pool.
  let active = 0;
  let nextIdx = 0;
  const total = paths.length;
  results.length = total;

  await new Promise<void>((resolveAll) => {
    let settled = false;
    let completedCount = 0;

    const tryLaunch = () => {
      while (active < limit && nextIdx < total) {
        const idx = nextIdx++;
        const dirPath = paths[idx] as string;
        active++;

        void runIn(run, dirPath)
          .then((result) => {
            results[idx] = result;
          })
          .finally(() => {
            active--;
            completedCount++;
            if (completedCount === total && !settled) {
              settled = true;
              resolveAll();
            } else {
              tryLaunch();
            }
          });
      }
    };

    if (total === 0) {
      resolveAll();
    } else {
      tryLaunch();
    }
  });
  return results;
};

/**
 * Parallel mode: run every directory, print the buffered output in
 * discovery order, then report the failures.
 *
 * @returns The first failure's exit code, or `undefined` when none counts.
 */
export const runParallel = async (
  run: DirectoryRun,
  paths: string[],
  limit: number,
): Promise<number | undefined> => {
  const { logger } = run;
  const results = await runPool(run, paths, limit);
  const failures: ParallelResult[] = [];

  for (const result of results) {
    logDirectoryHeader(logger, result.dirPath, run.headerCommand);
    if (result.renderError !== undefined) logger.error(result.renderError);
    writeCaptured(process.stdout, result.stdout);
    writeCaptured(process.stderr, result.stderr);
    if (result.exitCode !== 0) failures.push(result);
  }

  if (failures.length > 0 && !run.ignoreErrors) {
    logger.error('');
    logger.error(
      `${String(failures.length)} of ${String(paths.length)} directories failed:`,
    );
    for (const f of failures) {
      logger.error(`  ${f.dirPath} (exit code ${String(f.exitCode)})`);
    }
    logger.info('');
    return failures[0]?.exitCode ?? 1;
  }
  return undefined;
};

/**
 * Sequential mode: run each directory in turn and stop at the first failure.
 *
 * @returns The failure's exit code, or `undefined` when none counts.
 */
export const runSequential = async (
  run: DirectoryRun,
  paths: string[],
  capture: boolean,
): Promise<number | undefined> => {
  const { logger } = run;
  for (const p of paths) {
    logDirectoryHeader(logger, p, run.headerCommand);

    const rendered = run.render(p);
    let exitCode = 1;
    if (!rendered.ok) logger.error(rendered.message);
    else
      try {
        exitCode = await runCommand(rendered.value, run.shell, {
          cwd: p,
          env: run.env,
          stdio: capture ? 'pipe' : 'inherit',
          verbatimArgs: true,
        });
      } catch (error) {
        if (!run.ignoreErrors) throw error;
      }
    if (exitCode !== 0 && !run.ignoreErrors) {
      logger.error('');
      logger.error(`${p} failed (exit code ${String(exitCode)}); stopping.`);
      logger.info('');
      return exitCode;
    }
  }
  return undefined;
};
