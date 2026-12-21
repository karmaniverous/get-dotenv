/**
 * Placeholder insertion in a POSIX shell command string (bash, sh, zsh, Git
 * Bash): tracks `\`, `'…'` and `"…"` so each value reads back literally
 * where it sits. A placeholder right after an unescaped `$` is a render
 * error: the `$` would expand the value. Pure, no I/O.
 */
import { quoteForShell } from '../shell';
import {
  escapedPlaceholderAt,
  placeholderAt,
  type PlaceholderValues,
} from './placeholders';

/** Where a placeholder sits. */
type State = 'bare' | 'single' | 'double';

/** A value inside `"…"`: `\` before each `\`, `"`, `$` and backtick. */
const inDouble = (value: string) => value.replace(/[\\"$`]/g, '\\$&');

/** A value inside `'…'`: each `'` closes, escapes and reopens. */
const inSingle = (value: string) => value.replace(/'/g, "'\\''");

/**
 * Render a POSIX shell command string.
 *
 * @param command - The command as written.
 * @param values - The placeholder values.
 * @param shell - The shell (for {@link quoteForShell}).
 */
export const renderPosix = (
  command: string,
  values: PlaceholderValues,
  shell: string,
): string => {
  let out = '';
  let state: State = 'bare';
  // The text just written is a `$` that expands what follows.
  let dollar = false;
  for (let i = 0; i < command.length;) {
    const escaped = escapedPlaceholderAt(command, i);
    if (escaped !== undefined) {
      out += escaped.text;
      i += escaped.text.length + 1;
      dollar = false;
      continue;
    }
    const match = placeholderAt(command, i);
    if (match !== undefined) {
      if (dollar)
        throw values.error(
          match,
          'a $ right before it would expand the value; escape the $ or move it',
        );
      const text = values.text(match);
      out +=
        state === 'bare'
          ? quoteForShell(text, shell)
          : state === 'single'
            ? inSingle(text)
            : inDouble(text);
      i += match.text.length;
      continue;
    }
    const c = command.charAt(i);
    dollar = c === '$' && state !== 'single';
    if (c === '\\' && state !== 'single') {
      out += command.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (state === 'bare' && (c === "'" || c === '"'))
      state = c === "'" ? 'single' : 'double';
    else if (
      (state === 'single' && c === "'") ||
      (state === 'double' && c === '"')
    )
      state = 'bare';
    out += c;
    i += 1;
  }
  return out;
};
