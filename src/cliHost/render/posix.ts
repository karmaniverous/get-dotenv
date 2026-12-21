/**
 * Placeholder insertion in a POSIX shell command string (bash, sh, zsh, Git
 * Bash): tracks `\`, `'…'` and `"…"` so each value reads back literally
 * where it sits. A placeholder right after an unescaped `$` or `$name` is a
 * render error: the shell would expand the value. So is one after syntax it
 * doesn't track: backticks, `${…}` beyond a plain name, `$(…)` inside `"…"`,
 * arithmetic (`$((…))`, `$[…]`, `((…))`, `[[…]]`, an array subscript),
 * `$'…'`, heredocs, comments and `\` line continuations. An escaped
 * placeholder's text must not hold quoting characters. Pure, no I/O.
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

// `${name}`, `${1}` or `${@}`: a braced parameter with nothing else inside.
const SIMPLE_BRACE = /^\$\{(?:[A-Za-z_]\w*|\d+|[@*#?$!-])\}/;

/**
 * The shell syntax that starts at `i` whose quoting the renderer doesn't
 * track, or `undefined`. A placeholder anywhere after it is refused.
 *
 * @param command - The command.
 * @param i - A position outside `'…'` that no `\` escapes.
 * @param state - Whether `i` is bare or inside `"…"`.
 */
const unmodelled = (
  command: string,
  i: number,
  state: 'bare' | 'double',
): string | undefined => {
  const c = command.charAt(i);
  const next = command.charAt(i + 1);
  const two = c + next;
  // The shell drops `\` and the line break before it reads the line, which
  // can join text the scanner reads apart.
  if (c === '\\' && (next === '\n' || next === '\r'))
    return 'a \\ line continuation';
  if (c === '`') return 'a backtick command substitution';
  if (c === '$' && next === '{' && !SIMPLE_BRACE.test(command.slice(i)))
    return 'a ${…} expansion';
  // Arithmetic reads a value's text as an expression, `$(…)` included.
  if (two === '$[' || command.startsWith('$((', i))
    return 'an arithmetic expansion';
  if (state === 'double') return two === '$(' ? 'a $(…) inside "…"' : undefined;
  if (two === '((') return 'a ((…)) command';
  if (two === '[[') return 'a [[…]] command';
  // `name[…]=` and `([…]=` in an array literal: the subscript is arithmetic.
  if (
    c === '[' &&
    /^\[[^\n]*\]\+?=/.test(command.slice(i)) &&
    /(?:^|[\s;&|(])(?:[A-Za-z_]\w*)?$/.test(command.slice(0, i))
  )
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
  for (let i = 0; i < command.length;) {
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
    if (state !== 'single') after ??= unmodelled(command, i, state);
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
