/**
 * Placeholder insertion in a PowerShell command string (`powershell.exe`,
 * `pwsh`): a placeholder outside quotes makes its whole word one
 * single-quoted string (`& ` in command position); inside quotes the value
 * is escaped for the quotes. A placeholder right after `$` or `$name` in
 * `"…"` is a render error, and so is one after syntax it doesn't track:
 * `$(…)` inside `"…"`, `${…}` holding a quote or backtick, here-strings, any
 * unquoted `#` and the stop-parsing marker `--%`. An escaped placeholder's
 * text must not hold quoting characters. Pure, no I/O.
 */
import { powerShellLiteral, quoteForShell } from '../shell';
import {
  escapedPlaceholderAt,
  type Match,
  placeholderAt,
  type PlaceholderValues,
} from './placeholders';

const SINGLE = /['\u2018-\u201B]/;
const DOUBLE = /["\u201C-\u201E]/;
// Text in a bare word that a single-quoted rewrite would change the meaning of.
const UNSAFE = /[`$@,<>'"\u2018-\u201E]/;

// `${name}` or `${env:PATH}`: a braced variable with no quote or backtick.
const SIMPLE_BRACE = /^\$\{[^}`'"\u2018-\u201E]*\}/;

/**
 * The PowerShell syntax that starts at `i` whose quoting the renderer
 * doesn't track, or `undefined`. A placeholder anywhere after it is refused.
 *
 * @param command - The command.
 * @param i - A position outside `'…'` that no backtick escapes.
 * @param state - Whether `i` is bare or inside `"…"`.
 */
const unmodelled = (
  command: string,
  i: number,
  state: 'bare' | 'double',
): string | undefined => {
  const c = command.charAt(i);
  const next = command.charAt(i + 1);
  if (c === '$' && next === '{' && !SIMPLE_BRACE.test(command.slice(i)))
    return 'a ${…} variable';
  if (state === 'double')
    return c === '$' && next === '(' ? 'a $(…) inside "…"' : undefined;
  if (c === '@' && (SINGLE.test(next) || DOUBLE.test(next)))
    return 'a here-string';
  // A `#` can start a comment mid-word too (after a closing quote or a
  // comma), so any unquoted `#` counts.
  if (c === '#') return 'a comment';
  return undefined;
};

/** A bare word being collected. */
interface Word {
  /** The word as written, with in-quote placeholders already rendered. */
  raw: string;
  /** The word's text, with outside-quote placeholders' values. */
  text: string;
  /** The first placeholder it holds outside quotes. */
  placeholder: Match | undefined;
  /** The first placeholder it holds inside quotes. */
  quotedPlaceholder: Match | undefined;
  /** The argument PowerShell makes of the word, with values in it. */
  meaning: string;
  /**
   * Its meaning depends on expansion: `$`, `@`, `,`, `<`, `>` or a backtick
   * escape (backtick-n, for example) outside quotes, or `$` or a backtick in
   * `"…"`.
   */
  dynamic: boolean;
  /** It holds text a single-quoted rewrite can't keep. */
  unsafe: boolean;
  /** It starts in command position. */
  command: boolean;
}

/**
 * Render a PowerShell command string.
 *
 * @param command - The command as written.
 * @param values - The placeholder values.
 * @param shell - The shell: `powershell.exe` or `pwsh` (path or name).
 * @param windowsPowerShell - The shell is Windows PowerShell 5.1.
 */
export const renderPowerShell = (
  command: string,
  values: PlaceholderValues,
  shell: string,
  windowsPowerShell: boolean,
): string => {
  let out = '';
  let state: 'bare' | 'single' | 'double' = 'bare';
  let commandPosition = true;
  let word: Word | undefined;
  // The text just written is a `$` inside "…", and a name after it, which a
  // value's text would extend or replace.
  let dollar = false;
  // The first syntax met whose quoting isn't tracked.
  let after: string | undefined;

  const flush = () => {
    if (word === undefined) return;
    const { placeholder, unsafe, text, raw } = word;
    const first = placeholder ?? word.quotedPlaceholder;
    if (windowsPowerShell && first !== undefined) {
      // Windows PowerShell 5.1 re-quotes a native argument's text by its own
      // rules, so a word holding a value is rebuilt from what it means.
      if (word.dynamic)
        throw values.error(
          first,
          'on Windows PowerShell, the word that holds it must not use $, @, comma, <, > or a backtick escape such as `n outside quotes, or $ or a backtick inside "…"',
        );
      out += word.command
        ? `& ${powerShellLiteral(word.meaning)}`
        : quoteForShell(word.meaning, shell);
    } else if (placeholder === undefined) {
      // A word's quotes don't stop PowerShell reading it as --%.
      if (first !== undefined && word.meaning === '--%')
        throw values.error(
          first,
          'PowerShell reads an argument --% as its stop-parsing marker, even quoted',
        );
      out += raw;
      // The rest of the line goes to the program unparsed.
      if (first === undefined && word.meaning === '--%')
        after ??= 'the stop-parsing marker --%';
    } else if (unsafe)
      throw values.error(
        placeholder,
        'on PowerShell, quote the word that holds it (the word has a quote, backtick, $, @, comma, < or >)',
      );
    else
      out += word.command
        ? `& ${powerShellLiteral(text)}`
        : quoteForShell(text, shell);
    // An assignment's value is a pipeline: its first word is a command.
    if (/^(?:[-+*/%]|\?\?)?=$/.test(raw)) commandPosition = true;
    word = undefined;
  };
  const current = (): Word => {
    word ??= {
      raw: '',
      text: '',
      placeholder: undefined,
      quotedPlaceholder: undefined,
      meaning: '',
      dynamic: false,
      unsafe: false,
      command: commandPosition,
    };
    commandPosition = false;
    return word;
  };

  for (let i = 0; i < command.length;) {
    const c = command.charAt(i);
    const next = command.charAt(i + 1);
    const escaped = escapedPlaceholderAt(command, i);
    const match = escaped ?? placeholderAt(command, i);
    if (match !== undefined && !escaped && after !== undefined)
      throw values.error(
        match,
        `it comes after ${after}, where the renderer can't tell how PowerShell will read it`,
      );
    if (match !== undefined) {
      const w = current();
      i += match.text.length + (escaped ? 1 : 0);
      if (escaped) {
        values.literal(match);
        w.raw += match.text;
        w.text += match.text;
        w.meaning += match.text;
      } else if (state === 'bare') {
        w.placeholder ??= match;
        w.raw += match.text;
        const value = values.text(match);
        w.text += value;
        w.meaning += value;
      } else {
        if (dollar)
          throw values.error(
            match,
            'a $ or $name right before it would expand the value; escape the $ or move it',
          );
        const value = values.text(match);
        w.quotedPlaceholder ??= match;
        w.meaning += value;
        if (state === 'single')
          w.raw += value.replace(/['\u2018-\u201B]/g, '$&$&');
        else w.raw += value.replace(/[`$"\u201C-\u201E]/g, '`$&');
      }
      continue;
    }

    if (state !== 'bare') {
      const w = current();
      const closing = state === 'single' ? SINGLE : DOUBLE;
      dollar =
        state === 'double' &&
        (c === '$' || (dollar && /[\p{L}\p{Nd}_:?]/u.test(c)));
      if (state === 'double') after ??= unmodelled(command, i, state);
      if (state === 'double' && (c === '`' || c === '$')) w.dynamic = true;
      if (state === 'double' && c === '`') {
        w.raw += c + next;
        i += 2;
      } else if (closing.test(c) && closing.test(next)) {
        w.raw += c + next;
        w.meaning += c;
        i += 2;
      } else {
        if (closing.test(c)) state = 'bare';
        else w.meaning += c;
        w.raw += c;
        i += 1;
      }
      continue;
    }

    // A backtick before a line break continues the line: whitespace.
    if (c === '`' && (next === '\n' || next === '\r')) {
      flush();
      const n = next === '\r' && command.charAt(i + 2) === '\n' ? 3 : 2;
      out += command.slice(i, i + n);
      i += n;
      continue;
    }
    if (/\s/.test(c)) {
      flush();
      if (c === '\n' || c === '\r') commandPosition = true;
      out += c;
      i += 1;
      continue;
    }
    if (/[;|&(){}]/.test(c)) {
      flush();
      const pair = (c === '&' || c === '|') && next === c;
      out += pair ? c + next : c;
      i += pair ? 2 : 1;
      commandPosition = pair || /[;|({]/.test(c);
      continue;
    }

    after ??= unmodelled(command, i, state);
    const w = current();
    if (UNSAFE.test(c)) w.unsafe = true;
    if (/[$@,<>]/.test(c)) w.dynamic = true;
    if (c === '`') {
      // `` `n ``, `` `t ``, `` `u{…} `` and the like are escape sequences.
      if (/[0-9a-z]/i.test(next)) w.dynamic = true;
      w.raw += c + next;
      w.text += next;
      w.meaning += next;
      i += 2;
      continue;
    }
    if (SINGLE.test(c)) state = 'single';
    else if (DOUBLE.test(c)) state = 'double';
    else w.meaning += c;
    w.raw += c;
    w.text += c;
    i += 1;
  }
  flush();
  return out;
};
