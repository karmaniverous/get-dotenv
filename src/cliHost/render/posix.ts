/**
 * Placeholder insertion in a POSIX shell command string (bash, sh, zsh, Git
 * Bash): tracks `\`, `'…'` and `"…"` so each value reads back literally
 * where it sits. A placeholder right after an unescaped `$` or `$name` is a
 * render error: the shell would expand the value. So is one after syntax it
 * doesn't track: backticks, `${…}` beyond a plain name, `$(…)` inside `"…"`,
 * arithmetic (`$((…))`, `$[…]`, `((…))`, `[[…]]`, an assignment's array
 * subscript), `$'…'`, heredocs, comments and a `\` before a carriage return.
 * Commands that evaluate their arguments (`eval`, `let`, `bash -c`, and
 * `read`, `unset`, `printf -v`, `test -v`, `declare` or `local` given a
 * `name[…]`) are the user's responsibility: the renderer models the parser
 * only. A `\` line continuation is read as the shell reads it: it joins the
 * lines. An escaped placeholder's text must not hold quoting
 * characters. Pure, no I/O.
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
 * The command with each `\` line continuation outside `'…'` removed, as the
 * shell reads it.
 *
 * @param command - The command as written.
 */
const joinLines = (command: string) => {
  let text = '';
  let quote = '';
  for (let i = 0; i < command.length;) {
    // A placeholder is one unit to the scan, whatever its key holds.
    const match = placeholderAt(command, i);
    if (match !== undefined) {
      text += match.text;
      i += match.text.length;
      continue;
    }
    const c = command.charAt(i);
    if (c === '\\' && quote !== "'") {
      const pair = command.slice(i, i + 2);
      if (pair !== '\\\n') text += pair;
      i += 2;
      continue;
    }
    if (quote === '' && (c === "'" || c === '"')) quote = c;
    else if (c === quote) quote = '';
    text += c;
    i += 1;
  }
  return text;
};

/**
 * Whether the `[` at `i` follows a name that starts a word, a placeholder
 * counting as part of the name, or starts a word itself (an array literal's
 * `[…]=`; any other word starting with `[`, such as a `[` command or an
 * argument, is then over-refused when a `]=` follows in the command).
 *
 * @param command - The command.
 * @param i - The position of the `[`.
 */
const afterName = (command: string, i: number) => {
  let j = i;
  for (;;) {
    if (/\w/.test(command.charAt(j - 1))) j -= 1;
    else if (
      command.startsWith('}}', j - 2) &&
      command.lastIndexOf('{{', j - 3) >= 0
    )
      j = command.lastIndexOf('{{', j - 3);
    else break;
  }
  return j === 0 || /[\s;&|()]/.test(command.charAt(j - 1));
};

// `${name}`, `${1}` or `${@}`: a braced parameter with nothing else inside.
const SIMPLE_BRACE = /^\$\{(?:[A-Za-z_]\w*|\d+|[@*#?$!-])\}/;

/**
 * The shell syntax that starts at `i` whose quoting the renderer doesn't
 * track, or `undefined`. A placeholder anywhere after it is refused.
 *
 * @param command - The command, with continuations joined.
 * @param i - A position outside `'…'` that no `\` escapes.
 * @param state - Whether `i` is bare or inside `"…"`.
 * @param lastAssign - Where the command's last `]=` or `]+=` starts.
 */
const unmodelled = (
  command: string,
  i: number,
  state: 'bare' | 'double',
  lastAssign: number,
): string | undefined => {
  const c = command.charAt(i);
  const next = command.charAt(i + 1);
  const two = c + next;
  // Not a continuation, but a shell may read it as one.
  if (c === '\\' && next === '\r') return 'a \\ before a carriage return';
  if (c === '`') return 'a backtick command substitution';
  if (c === '$' && next === '{' && !SIMPLE_BRACE.test(command.slice(i)))
    return 'a ${…} expansion';
  // Arithmetic reads a value's text as an expression, `$(…)` included.
  if (two === '$[' || command.startsWith('$((', i))
    return 'an arithmetic expansion';
  if (state === 'double') return two === '$(' ? 'a $(…) inside "…"' : undefined;
  if (two === '((') return 'a ((…)) command';
  if (two === '[[') return 'a [[…]] command';
  // `name[…]=` and `([…]=` in an array literal: the subscript, which may
  // span lines, is arithmetic.
  if (c === '[' && i < lastAssign && afterName(command, i))
    return 'an array subscript';
  if (two === "$'") return "a $'…' string";
  if (two === '<<') return 'a heredoc';
  if (c === '#' && (i === 0 || /[\s;&|()<>]/.test(command.charAt(i - 1))))
    return 'a comment';
  return undefined;
};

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
  // The text just written is a `$` and a name after it, which a value's text
  // would extend or replace.
  let dollar = false;
  // An escaped placeholder's text runs to here: read as ordinary text.
  let literalEnd = 0;
  // The first syntax met whose quoting isn't tracked.
  let after: string | undefined;
  const view = joinLines(command);
  const lastAssign = Math.max(view.lastIndexOf(']='), view.lastIndexOf(']+='));
  // How many characters the continuations so far took out of `view`.
  let joinedOut = 0;
  for (let i = 0; i < command.length;) {
    if (state !== 'single' && command.startsWith('\\\n', i)) {
      // A line continuation: the shell joins the lines, so it is skipped.
      out += '\\\n';
      i += 2;
      joinedOut += 2;
      continue;
    }
    const escaped =
      i < literalEnd ? undefined : escapedPlaceholderAt(command, i);
    if (escaped !== undefined) {
      // Drop the backslash; the placeholder's text is then read as written.
      values.literal(escaped);
      dollar = false;
      i += 1;
      literalEnd = i + escaped.text.length;
      continue;
    }
    const match = i < literalEnd ? undefined : placeholderAt(command, i);
    if (match !== undefined) {
      if (dollar)
        throw values.error(
          match,
          'a $ or $name right before it would expand the value; escape the $ or move it',
        );
      if (after !== undefined)
        throw values.error(
          match,
          `it comes after ${after}, where the renderer can't tell how the shell will read it`,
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
    dollar = state !== 'single' && (c === '$' || (dollar && /\w/.test(c)));
    if (state !== 'single')
      after ??= unmodelled(view, i - joinedOut, state, lastAssign);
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
