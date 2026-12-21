/**
 * `renderCommand`: replace `{{pkg.…}}`, `{{env.…}}` and `{{params.…}}` in a
 * command, each value inserted so the effective shell reads it back
 * literally; every other `{{…}}` is left as written. Pure, no I/O (`pkg` is
 * read through the caller's function, if it passes one).
 */
import { tokenize } from '@/src/util';

import { osDefaultShell, shellKind } from '../shell';
import { renderCmd } from './cmdExe';
import {
  PlaceholderValues,
  type RenderData,
  renderToken,
} from './placeholders';
import { renderPosix } from './posix';
import { renderPowerShell } from './powershell';

/**
 * Render a command's placeholders.
 *
 * - **argv** (an array): each token is one argument, so each value goes in as
 *   is; quote the tokens for a shell afterwards (`joinForShell`).
 * - **A string with the shell off** (`shell: false`): split with the
 *   shell-off tokenizer, then each token is rendered as argv, so the result
 *   is argv. A token that was only a placeholder and renders empty stays an
 *   empty argument.
 * - **A string with a shell** (`true` for the OS default, or a shell path or
 *   name): scanned with that shell's quoting rules, and each value is
 *   inserted so the shell reads it back literally where it sits (outside
 *   quotes, inside `'…'` or inside `"…"`), for POSIX shells, PowerShell
 *   (`powershell.exe`, `pwsh`) and `cmd.exe`.
 *
 * A placeholder is `{{`, optional spaces, `pkg`, `env` or `params`, one or
 * more `.key` segments (any characters but whitespace, `.`, `{` and `}`),
 * optional spaces and `}}`. Any other `{{…}}` (a Go template, `{{pkg}}`) is
 * left as written, and `\{{` before a placeholder gives it literally. A
 * string value is inserted as is, a number or boolean as its JSON text; an
 * empty string is a value. On Windows, `env` keys match without regard to
 * case.
 *
 * @param command - The command: a string or argv.
 * @param data - What the placeholders read.
 * @param shell - The effective shell: `false` for none, `true` for the OS
 *   default, or a shell path or name.
 * @returns The rendered command: a string for a string with a shell, argv
 *   otherwise.
 * @throws `RenderError` for a placeholder with no value, a `null`,
 *   array or object value, a value the shell can't carry where it sits, a
 *   placeholder after shell syntax the renderer doesn't track (Decision 67),
 *   or an escaped placeholder holding a quote, backtick, `$`, `%`, `#` or
 *   backslash.
 *   The message names the command as written and the placeholder, never a
 *   value.
 *
 * @public
 */
export function renderCommand(
  command: readonly string[],
  data: RenderData,
  shell: string | boolean,
): string[];
export function renderCommand(
  command: string | readonly string[],
  data: RenderData,
  shell: string | boolean,
): string | string[];
export function renderCommand(
  command: string | readonly string[],
  data: RenderData,
  shell: string | boolean,
): string | string[] {
  const written = typeof command === 'string' ? command : command.join(' ');
  const values = new PlaceholderValues(written, data);
  if (typeof command !== 'string' || shell === false)
    return (typeof command === 'string' ? tokenize(command) : command).map(
      (token) => renderToken(token, values),
    );

  const effective = shell === true ? osDefaultShell() : shell;
  switch (shellKind(effective)) {
    case 'cmd':
      return renderCmd(command, values, effective);
    case 'powershell':
      return renderPowerShell(command, values, effective, true);
    case 'pwsh':
      return renderPowerShell(command, values, effective, false);
    default:
      return renderPosix(command, values, effective);
  }
}
