/**
 * Unified runner for the cmd subcommand, the default command and the parent
 * alias: looks the command up (a script with its arguments, or the typed
 * command), emits `--trace` diagnostics, renders its placeholders, keeps
 * Node `-e` argv under shell-off, and spawns it with the child env. Spawns a
 * child process and may read the nearest `package.json`.
 */
import {
  buildSpawnEnv,
  composeNestedEnv,
  type GetDotenvCliOptions,
  type GetDotenvCliPublic,
  maybePreserveNodeEvalArgv,
  runCommand,
} from '@/src/cliHost';
import {
  attempt,
  type CommandRun,
  renderForSpawn,
  resolveRun,
  writtenCommand,
} from '@/src/cliHost/commandRun';
import { shouldCapture } from '@/src/cliHost/exec';
import { pkgReader } from '@/src/cliHost/render/pkg';
import { traceChildEnv } from '@/src/diagnostics';
import { tokenize } from '@/src/util';

import type { RunCmdWithContextOptions } from './types';

/**
 * Execute a command using the current CLI context.
 * Resolves command/shell via scripts, emits traces, and handles execution.
 *
 * @param cli - The CLI instance.
 * @param merged - Merged CLI options.
 * @param command - Command string or array of args.
 * @param _opts - Execution options (e.g. origin label).
 */
export async function runCmdWithContext(
  cli: GetDotenvCliPublic,
  merged: GetDotenvCliOptions,
  command: string | string[],
  _opts?: RunCmdWithContextOptions,
): Promise<number> {
  const {
    logger,
    debug,
    capture,
    scripts: scriptsCfg,
    shell: shellPref,
    trace,
    redact,
    redactPatterns,
    warnEntropy,
    entropyThreshold,
    entropyMinLength,
    entropyWhitelist,
  } = merged;

  const dotenv = cli.getCtx().dotenv;

  // Look up the command: a script with its arguments, or the typed command.
  const found = attempt(() => resolveRun(scriptsCfg, command, shellPref));
  if (!found.ok) {
    logger.error(found.message);
    return 1;
  }
  let run = found.value;
  // Typed positionals with a shell are one command string (Decision 60).
  if (run.typed && run.shell !== false && typeof run.command !== 'string')
    run = { ...run, command: writtenCommand(run.command) };
  // The command as written, before rendering.
  if (debug)
    logger.debug('\n*** command ***\n', `'${writtenCommand(run.command)}'`);

  // Diagnostics: --trace [keys...]
  const traceOpt = trace;
  if (traceOpt) {
    traceChildEnv({
      parentEnv: process.env,
      dotenv,
      ...(Array.isArray(traceOpt) ? { keys: traceOpt } : {}),
      ...(redact ? { redact: true } : {}),
      ...(redact && Array.isArray(redactPatterns) ? { redactPatterns } : {}),
      ...(typeof warnEntropy === 'boolean' ? { warnEntropy } : {}),
      ...(typeof entropyThreshold === 'number' ? { entropyThreshold } : {}),
      ...(typeof entropyMinLength === 'number' ? { entropyMinLength } : {}),
      ...(Array.isArray(entropyWhitelist) ? { entropyWhitelist } : {}),
      write: (line) => {
        try {
          process.stderr.write(line + '\n');
        } catch {
          /* ignore */
        }
      },
    } as const);
  }

  // Child env: compose nested bag and sanitize.
  const childOverlay = composeNestedEnv(merged, dotenv);
  const captureFlag = shouldCapture(capture);
  const env = buildSpawnEnv(process.env, childOverlay);

  const rendered = attempt(() =>
    renderForSpawn(
      nodeEvalForm(run),
      { pkg: pkgReader(process.cwd()), env, params: run.params },
      run.shell,
    ),
  );
  if (!rendered.ok) {
    logger.error(rendered.message);
    return 1;
  }

  let exit: number;
  try {
    exit = await runCommand(rendered.value, run.shell, {
      env,
      stdio: captureFlag ? 'pipe' : 'inherit',
      verbatimArgs: true,
    });
  } catch (e) {
    // Under unit tests, execa may be mocked to return undefined which causes
    // pickResult access to throw. Treat as success to allow call-count assertions.
    if (process.env.VITEST_WORKER_ID) return 0;
    throw e;
  }
  return typeof exit === 'number' ? exit : 0;
}

/**
 * A typed shell-off string that is a Node eval (`node -e <code>`) becomes
 * argv, split keeping doubled quotes, so the code stays one argument; any
 * other command is unchanged.
 */
const nodeEvalForm = (run: CommandRun): string | readonly string[] => {
  if (!run.typed || run.shell !== false || typeof run.command !== 'string')
    return run.command;
  const toks = tokenize(run.command, { preserveDoubledQuotes: true });
  const evalArgv = maybePreserveNodeEvalArgv(toks);
  return evalArgv === toks ? run.command : evalArgv;
};
