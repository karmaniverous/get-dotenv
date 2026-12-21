/**
 * Placeholder insertion in a POSIX shell command string (bash, sh, zsh, Git
 * Bash): tracks `\`, `'…'` and `"…"` so each value reads back literally
 * where it sits. A placeholder right after an unescaped `$` or `$name` is a
 * render error: the shell would expand the value. So is one after syntax it
 * doesn't track: backticks, `${…}` beyond a plain name, `$(…)` inside `"…"`,
 * arithmetic (`$((…))`, `$[…]`, `((…))`, `[[…]]`, an assignment's array
 * subscript), `$'…'`, heredocs, comments and a `\` before a carriage return.
 * A placeholder inside `name[…]` is refused too (bash reads a subscript as
 * arithmetic). A `\` line continuation is read as the shell reads it: it
 * joins the lines. An escaped placeholder's text must not hold quoting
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

/** Text with each `\` line continuation removed, as the shell reads it. */
const joined = (text: string) =>
  text.replace(/\\([\s\S])/g, (pair, c: string) => (c === '\n' ? '' : pair));

// A name at the start of a word, right before a `[`.
const NAME_BEFORE = /(?:^|[\s;&|(])[A-Za-z_]\w*$/;

// `${name}`, `${1}` or `${@}`: a braced parameter with nothing else inside.
const SIMPLE_BRACE = /^\$\{(?:[A-Za-z_]\w*|\d+|[@*#?$!-])\}/;

/**
 * The shell syntax that starts at `i` whose quoting the renderer doesn't
 * track, or `undefined`. A placeholder anywhere after it is refused.
 *
 * @param command - The command, with continuations after `i` joined.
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
  // `name[…]=` and `([…]=` in an array literal: the subscript is arithmetic.
  // A placeholder inside `name[…]` itself is refused where it sits.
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
  // How many `[` deep inside a `name[…]` subscript.
  let subscript = 0;
  for (let i = 0; i < command.length;) {
    if (state !== 'single' && command.startsWith('\\\n', i)) {
      // A line continuation: the shell joins the lines, so it is skipped.
      out += '\\\n';
      i += 2;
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
      if (subscript > 0)
        throw values.error(
          match,
          'it is inside an array subscript, which bash reads as arithmetic',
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
      after ??= unmodelled(
        command.slice(0, i) + joined(command.slice(i)),
        i,
        state,
      );
    if (state === 'bare') {
      if (c === '[' && (subscript > 0 || NAME_BEFORE.test(command.slice(0, i))))
        subscript += 1;
      else if (c === ']' && subscript > 0) subscript -= 1;
      else if (/[\s;&|()<>]/.test(c)) subscript = 0;
    }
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
