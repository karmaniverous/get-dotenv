/**
 * The executor core behind `runCommand` and `runCommandResult`: turns a
 * command and shell setting into one execa call (argv for the shell off, a
 * command string for a shell) and maps its result or error to an outcome.
 * Spawns child processes.
 */
import { execa } from 'execa';

import { tokenize } from '@/src/util';

import type {
  RunCommandOptions,
  RunCommandResult,
  RunCommandResultOptions,
} from './exec';
import { stripOne } from './invoke';
import { joinForShell, osDefaultShell } from './shell';

const dbg = (...args: unknown[]) => {
  if (process.env.GETDOTENV_DEBUG) {
    // Use stderr to avoid interfering with stdout assertions
    console.error('[getdotenv:run]', ...args);
  }
};

export interface ExecNormalizedOptions
  extends RunCommandOptions, RunCommandResultOptions {}

/**
 * Strip repeated symmetric outer quotes (single or double) until stable.
 * This is safe for argv arrays passed to execa (no quoting needed) and
 * avoids passing quote characters through to Node (for example
 * `node -e "<code>"`). Handles stacked quotes from shells like PowerShell:
 * `"""code"""` becomes `code`.
 *
 * @param s - An argument.
 */
export const stripOuterQuotes = (s: string): string => {
  let out = s;
  // Stop as soon as the ends are asymmetric or no quotes remain.
  for (let next = stripOne(out); next !== out; next = stripOne(out)) out = next;
  return out;
};

/** An execution outcome; `failure` is set when the child never ran. */
export interface ExecOutcome extends RunCommandResult {
  /** `Error: <message>` for a spawn failure, also appended to `stderr`. */
  failure?: string;
}

/**
 * Extract exitCode/stdout/stderr from an execa result or error.
 *
 * An error with no exit code means the child never ran (missing command or
 * cwd, a timeout kill). It becomes exit code 127 for ENOENT and 1 otherwise,
 * with `Error: <message>` as the failure (#75), never NaN.
 */
const pickResult = (r: unknown): ExecOutcome => {
  const { exitCode, stdout, stderr, code, shortMessage, message } = r as {
    exitCode?: unknown;
    stdout?: unknown;
    stderr?: unknown;
    code?: unknown;
    shortMessage?: unknown;
    message?: unknown;
  };
  const out = typeof stdout === 'string' ? stdout : '';
  const err = typeof stderr === 'string' ? stderr : '';
  if (typeof exitCode === 'number') {
    return { exitCode, stdout: out, stderr: err };
  }
  const reason =
    typeof shortMessage === 'string'
      ? shortMessage
      : typeof message === 'string'
        ? message
        : 'the command could not be started';
  const failure = `Error: ${reason}`;
  return {
    exitCode: code === 'ENOENT' ? 127 : 1,
    stdout: out,
    stderr: err ? `${err}\n${failure}` : failure,
    failure,
  };
};

// Convert NodeJS.ProcessEnv (string | undefined values) to the shape execa
// expects (Readonly<Partial<Record<string, string>>>), dropping undefineds.
// A given env stays given when nothing is left: `{}` is an empty env, not
// "inherit process.env" (review 5916926264 #7).
const sanitizeEnv = (
  env?: NodeJS.ProcessEnv,
): Readonly<Partial<Record<string, string>>> | undefined => {
  if (!env) return undefined;
  return Object.fromEntries(
    Object.entries(env).filter(
      (e): e is [string, string] => typeof e[1] === 'string',
    ),
  );
};

/** The outcome of a command with nothing to run. */
const NOTHING_RUN: ExecOutcome = { exitCode: 0, stdout: '', stderr: '' };

/**
 * Run one execa call and map its result, or its error, to an outcome.
 *
 * @param mode - `plain` or `shell`, for the debug line.
 * @param invoke - The execa call.
 */
const runExeca = async (
  mode: 'plain' | 'shell',
  invoke: () => Promise<unknown>,
): Promise<ExecOutcome> => {
  try {
    const ok = pickResult(await invoke());
    dbg(`exit (${mode})`, { exitCode: ok.exitCode });
    return ok;
  } catch (e: unknown) {
    const out = pickResult(e);
    dbg(`exit:error (${mode})`, { exitCode: out.exitCode });
    return out;
  }
};

/**
 * A shell-off command as a file and its arguments: a string is tokenized, an
 * argv array keeps its tokens (outer quotes stripped from the arguments
 * unless `verbatim`).
 */
const plainArgv = (
  command: string | readonly string[],
  verbatim: boolean,
): { file: string | undefined; args: string[] } => {
  if (typeof command === 'string') {
    const tokens = tokenize(command);
    return { file: tokens[0], args: tokens.slice(1) };
  }
  const args = command.slice(1);
  return {
    file: command[0],
    args: verbatim ? args : args.map(stripOuterQuotes),
  };
};

/**
 * Core executor that normalizes shell/plain forms and capture/inherit modes.
 * Returns captured buffers; callers may stream stdout when desired.
 */
export async function execNormalized(
  command: string | readonly string[],
  shell: string | boolean | URL,
  opts: ExecNormalizedOptions = {},
): Promise<ExecOutcome> {
  const envSan = sanitizeEnv(opts.env);
  const stdio = opts.stdio ?? 'pipe';
  const execaOptions = {
    ...(opts.cwd !== undefined ? { cwd: opts.cwd } : {}),
    // The supplied env is the child's complete env (#88): execa must not
    // merge process.env back in, or an ambient key that differs only in case
    // wins on Windows and a key removed from the env comes back.
    ...(envSan !== undefined ? { env: envSan, extendEnv: false as const } : {}),
    stdio,
    ...(typeof opts.timeoutMs === 'number'
      ? { timeout: opts.timeoutMs, killSignal: 'SIGKILL' as const }
      : {}),
  };

  if (shell === false) {
    const { file, args } = plainArgv(command, opts.verbatimArgs === true);
    if (!file) return { ...NOTHING_RUN };
    dbg('exec (plain)', { file, args, stdio });
    return runExeca('plain', () => execa(file, args, execaOptions));
  }

  // Shell path: `true` is the OS default shell (#51). An argv array is
  // joined into one command string, each token quoted by that shell's rules
  // so metacharacters (spaces, quotes, $, parentheses, ...) survive.
  const shellResolved = shell === true ? osDefaultShell() : shell;
  const commandStr: string =
    typeof command === 'string'
      ? command
      : joinForShell(command, shellResolved);
  dbg('exec (shell)', {
    command: commandStr,
    shell: typeof shellResolved === 'string' ? shellResolved : 'custom',
    stdio,
  });
  // The shell gets the command string as is (#79): no re-splitting, so runs
  // of spaces and backslash escapes reach it unchanged.
  if (commandStr.trim() === '') return { ...NOTHING_RUN };
  return runExeca('shell', () =>
    execa(commandStr, { shell: shellResolved, ...execaOptions }),
  );
}
