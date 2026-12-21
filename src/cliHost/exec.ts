/**
 * `runCommand` and `runCommandResult`: run a command with or without a
 * shell, streaming or capturing its output. Spawns child processes.
 */
import { execNormalized } from './execCore';

/**
 * Helper to decide whether to capture child stdio.
 * Checks GETDOTENV_STDIO env var or the provided bag capture flag.
 */
export const shouldCapture = (bagCapture?: boolean): boolean =>
  process.env.GETDOTENV_STDIO === 'pipe' || Boolean(bagCapture);

/**
 * Result object returned by {@link runCommandResult}.
 *
 * @public
 */
export interface RunCommandResult {
  /**
   * Exit code of the child process.
   *
   * Conventionally, `0` indicates success. A child that never ran (missing
   * command or cwd, timeout kill) reports 127 for ENOENT and 1 otherwise,
   * with `Error: <message>` in `stderr`.
   */
  exitCode: number;
  /**
   * Captured standard output (stdout) as UTF-8 text.
   */
  stdout: string;
  /**
   * Captured standard error (stderr) as UTF-8 text.
   */
  stderr: string;
}

/**
 * Options for runCommandResult (buffered execution).
 *
 * @public
 */
export interface RunCommandResultOptions {
  /**
   * Working directory for the child process.
   */
  cwd?: string | URL;
  /**
   * Environment variables for the child process. Undefined values are dropped.
   * When given, even as `{}`, this is the child's complete environment:
   * `process.env` is not merged back in (build it with `buildSpawnEnv`). The
   * only additions are the platform minimum: on Windows, libuv copies
   * `HOMEDRIVE`, `HOMEPATH`, `LOGONSERVER`, `PATH`, `SYSTEMDRIVE`,
   * `SYSTEMROOT`, `TEMP`, `USERDOMAIN`, `USERNAME`, `USERPROFILE` and `WINDIR`
   * from the parent when the env lacks them; POSIX adds nothing.
   */
  env?: NodeJS.ProcessEnv;
  /**
   * Optional timeout (ms). Kills the child with SIGKILL on expiry.
   */
  timeoutMs?: number;
  /**
   * With the shell off, pass an argv array's arguments exactly as given.
   * By default each argument loses matching outer quotes (`"x"` and `'x'`
   * become `x`, repeatedly). Set it for argv that `renderCommand` produced,
   * so a rendered value reaches the child unchanged. A command string, and
   * any command run through a shell, is not affected.
   */
  verbatimArgs?: boolean;
}

/**
 * Options for runCommand (execution with optional inherit/pipe).
 *
 * @public
 */
export interface RunCommandOptions {
  /**
   * Working directory for the child process.
   */
  cwd?: string | URL;
  /**
   * Environment variables for the child process. Undefined values are dropped.
   * When given, even as `{}`, this is the child's complete environment:
   * `process.env` is not merged back in (build it with `buildSpawnEnv`). The
   * only additions are the platform minimum: on Windows, libuv copies
   * `HOMEDRIVE`, `HOMEPATH`, `LOGONSERVER`, `PATH`, `SYSTEMDRIVE`,
   * `SYSTEMROOT`, `TEMP`, `USERDOMAIN`, `USERNAME`, `USERPROFILE` and `WINDIR`
   * from the parent when the env lacks them; POSIX adds nothing.
   */
  env?: NodeJS.ProcessEnv;
  /**
   * Stdio strategy for the child process. `inherit` streams the child's
   * output; `pipe` buffers it and, after the child exits, writes its stdout
   * to stdout and its stderr to stderr.
   */
  stdio?: 'inherit' | 'pipe';
  /**
   * With the shell off, pass an argv array's arguments exactly as given.
   * By default each argument loses matching outer quotes (`"x"` and `'x'`
   * become `x`, repeatedly). Set it for argv that `renderCommand` produced,
   * so a rendered value reaches the child unchanged. A command string, and
   * any command run through a shell, is not affected.
   */
  verbatimArgs?: boolean;
}

/**
 * Execute a command and capture stdout/stderr (buffered).
 * - Preserves plain vs shell behavior and argv/string normalization.
 * - Never re-emits stdout/stderr to parent; returns captured buffers.
 * - Supports optional timeout (ms).
 */
export function runCommandResult(
  command: readonly string[],
  shell: false,
  opts?: RunCommandResultOptions,
): Promise<RunCommandResult>;
/**
 * Execute a command and capture stdout/stderr (buffered).
 *
 * @param command - Command string (shell) or argv array (shell-off supported).
 * @param shell - Shell setting: false for plain execution, true for the OS
 *   default shell (`pwsh.exe` on Windows when it is on `PATH`, else
 *   `powershell.exe`; `/bin/bash` elsewhere), or a
 *   shell path. An argv array is quoted for that shell.
 * @param opts - Execution options (cwd/env/timeout).
 * @returns A promise resolving to the captured result.
 */
export function runCommandResult(
  command: string | readonly string[],
  shell: string | boolean | URL,
  opts?: RunCommandResultOptions,
): Promise<RunCommandResult>;
/**
 * Execute a command and capture stdout/stderr (buffered).
 *
 * @param command - Command string (shell) or argv array (shell-off supported).
 * @param shell - Shell setting: false for plain execution, true for the OS
 *   default shell (`pwsh.exe` on Windows when it is on `PATH`, else
 *   `powershell.exe`; `/bin/bash` elsewhere), or a
 *   shell path. An argv array is quoted for that shell.
 * @param opts - Execution options (cwd/env/timeout).
 * @returns A promise resolving to the captured result.
 */
export async function runCommandResult(
  command: string | readonly string[],
  shell: string | boolean | URL,
  opts: RunCommandResultOptions = {},
): Promise<RunCommandResult> {
  // Build opts without injecting undefined (exactOptionalPropertyTypes-safe)
  const coreOpts: {
    stdio: 'pipe';
    cwd?: string | URL;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    verbatimArgs?: boolean;
  } = { stdio: 'pipe' };
  if (opts.cwd !== undefined) {
    coreOpts.cwd = opts.cwd;
  }
  if (opts.env !== undefined) {
    coreOpts.env = opts.env;
  }
  if (opts.timeoutMs !== undefined) {
    coreOpts.timeoutMs = opts.timeoutMs;
  }
  if (opts.verbatimArgs !== undefined)
    coreOpts.verbatimArgs = opts.verbatimArgs;

  const { exitCode, stdout, stderr } = await execNormalized(
    command,
    shell,
    coreOpts,
  );
  return { exitCode, stdout, stderr };
}

// Write captured child output, ending it with a newline.
const writeBuffered = (stream: NodeJS.WriteStream, text: string): void => {
  if (text) stream.write(text + (text.endsWith('\n') ? '' : '\n'));
};

/**
 * Execute a command and return its exit code.
 *
 * @param command - Command string (shell) or argv array (shell-off supported).
 * @param shell - Shell setting: false for plain execution, true for the OS
 *   default shell (`pwsh.exe` on Windows when it is on `PATH`, else
 *   `powershell.exe`; `/bin/bash` elsewhere), or a
 *   shell path. An argv array is quoted for that shell.
 * @param opts - Execution options (cwd/env/stdio).
 * @returns A promise resolving to the process exit code. When the child
 * never ran, `Error: <message>` is written to stderr and the code is 127
 * for ENOENT, else 1.
 */
export function runCommand(
  command: readonly string[],
  shell: false,
  opts: RunCommandOptions,
): Promise<number>;
/**
 * Execute a command and return its exit code.
 *
 * @param command - Command string (shell) or argv array (shell-off supported).
 * @param shell - Shell setting: false for plain execution, true for the OS
 *   default shell (`pwsh.exe` on Windows when it is on `PATH`, else
 *   `powershell.exe`; `/bin/bash` elsewhere), or a
 *   shell path. An argv array is quoted for that shell.
 * @param opts - Execution options (cwd/env/stdio).
 * @returns A promise resolving to the process exit code. When the child
 * never ran, `Error: <message>` is written to stderr and the code is 127
 * for ENOENT, else 1.
 */
export function runCommand(
  command: string | readonly string[],
  shell: string | boolean | URL,
  opts: RunCommandOptions,
): Promise<number>;
/**
 * Execute a command and return its exit code.
 *
 * @param command - Command string (shell) or argv array (shell-off supported).
 * @param shell - Shell setting: false for plain execution, true for the OS
 *   default shell (`pwsh.exe` on Windows when it is on `PATH`, else
 *   `powershell.exe`; `/bin/bash` elsewhere), or a
 *   shell path. An argv array is quoted for that shell.
 * @param opts - Execution options (cwd/env/stdio).
 * @returns A promise resolving to the process exit code. When the child
 * never ran, `Error: <message>` is written to stderr and the code is 127
 * for ENOENT, else 1.
 */
export async function runCommand(
  command: string | readonly string[],
  shell: string | boolean | URL,
  opts: RunCommandOptions,
): Promise<number> {
  // Build opts without injecting undefined (exactOptionalPropertyTypes-safe)
  const callOpts: RunCommandOptions = {};
  if (opts.cwd !== undefined) {
    callOpts.cwd = opts.cwd;
  }
  if (opts.env !== undefined) {
    callOpts.env = opts.env;
  }
  if (opts.stdio !== undefined) callOpts.stdio = opts.stdio;
  if (opts.verbatimArgs !== undefined)
    callOpts.verbatimArgs = opts.verbatimArgs;
  const ok = await execNormalized(command, shell, callOpts);
  if (opts.stdio === 'pipe') {
    // Re-emit the buffered output after the child exits: stdout to stdout,
    // stderr to stderr.
    writeBuffered(process.stdout, ok.stdout);
    writeBuffered(process.stderr, ok.stderr);
  } else if (ok.failure !== undefined) {
    // A child that never ran printed nothing: report why (#75).
    writeBuffered(process.stderr, ok.failure);
  }
  return ok.exitCode;
}
