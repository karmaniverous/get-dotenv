/**
 * The command a `cmd`, `batch` or `aws` invocation runs: `resolveRun` looks
 * it up (a script with its bound params, or the typed command) with its
 * effective shell, and `renderForSpawn` renders its placeholders for
 * `runCommand` with `verbatimArgs`; `attempt` turns their usage and render
 * errors into a message to log. Pure apart from what `data.pkg` reads.
 */
import { fileURLToPath } from 'node:url';

import { stripOuterQuotes } from './execCore';
import { type RenderData, RenderError } from './render/placeholders';
import { renderCommand } from './render/renderCommand';
import { resolveScript, ScriptUsageError } from './resolveScript';
import type { ScriptsTable } from './types';

/** A command to render and run. */
export interface CommandRun {
  /** The command as written: the script's `cmd`, or the input as typed. */
  command: string | readonly string[];
  /** The bound script params; `{}` for a typed command. */
  params: Record<string, string>;
  /** The effective shell: the script's own (D73), else the preference. */
  shell: string | boolean;
  /** Whether the input named no script. */
  typed: boolean;
}

/**
 * A `shell: true` in a script entry or plugin config means the root shell
 * when that is named, else the OS default (D73). A named shell and `false`
 * are kept.
 *
 * @param shell - The entry's own shell setting.
 * @param root - The root shell (the preference).
 */
export const followRootShell = (
  shell: string | boolean,
  root: string | boolean | undefined,
): string | boolean =>
  shell === true && typeof root === 'string' ? root : shell;

/**
 * Look up the command an input names, with its effective shell: an object
 * script's own `shell` (no shell when it has none; `true` follows the root
 * shell when that is named, D73), else the preference.
 *
 * @param scripts - The scripts table.
 * @param input - The command as typed: a string or argv.
 * @param shell - The shell preference.
 * @param root - The root shell a script's `shell: true` follows (default:
 *   the preference, which is the root shell outside `batch`).
 * @throws `ScriptUsageError` when a script gets the wrong number of
 *   arguments.
 */
export const resolveRun = (
  scripts: ScriptsTable | undefined,
  input: string | readonly string[],
  shell: string | boolean | undefined,
  root: string | boolean | undefined = shell,
): CommandRun => {
  const found = resolveScript(scripts, input);
  if ('command' in found)
    return {
      command: found.command,
      params: {},
      shell: shell ?? false,
      typed: true,
    };
  const { script, params } = found;
  return typeof script === 'string'
    ? { command: script, params, shell: shell ?? false, typed: false }
    : {
        command: script.cmd,
        params,
        shell: followRootShell(script.shell ?? false, root),
        typed: false,
      };
};

/**
 * The command as written, for headers and debug lines.
 *
 * @param command - A command string or argv.
 */
export const writtenCommand = (command: string | readonly string[]): string =>
  typeof command === 'string' ? command : command.join(' ');

/**
 * Render a command for `runCommand` with `verbatimArgs: true`. With the
 * shell off, an argv command's arguments first lose matching outer quotes,
 * as `runCommand` treats typed argv, so only the typed text is unquoted and
 * every value goes in as is.
 *
 * @param command - The command as written: a string or argv.
 * @param data - What the placeholders read.
 * @param shell - The effective shell (a `URL` names a shell file).
 * @returns A string for a string with a shell, argv otherwise.
 * @throws `RenderError` when a placeholder can't be rendered.
 */
export const renderForSpawn = (
  command: string | readonly string[],
  data: RenderData,
  shell: string | boolean | URL,
): string | string[] => {
  const effective = shell instanceof URL ? fileURLToPath(shell) : shell;
  const written =
    effective === false && typeof command !== 'string'
      ? command.map((token, i) => (i === 0 ? token : stripOuterQuotes(token)))
      : command;
  return renderCommand(written, data, effective);
};

/** What {@link attempt} got: the value, or a usage or render error's message. */
export type Attempt<T> =
  | {
      /** It worked. */
      ok: true;
      /** What `fn` returned. */
      value: T;
    }
  | {
      /** It failed with a usage or render error. */
      ok: false;
      /** The error's message. */
      message: string;
    };

/**
 * Run `fn`, turning a `ScriptUsageError` or `RenderError` into its message
 * (which names the command and the script's usage or the placeholder, never
 * a value). Any other error is thrown.
 *
 * @param fn - `resolveRun` or a render, for example.
 */
export const attempt = <T>(fn: () => T): Attempt<T> => {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    if (e instanceof ScriptUsageError || e instanceof RenderError)
      return { ok: false, message: e.message };
    throw e;
  }
};
