/**
 * Placeholder insertion in a `cmd.exe` command string: outside `"…"` a value
 * is argv-quoted and caret-escaped, inside `"…"` it goes in as is where
 * cmd.exe can carry it, and a command name must be the placeholder alone.
 * Pure, no I/O.
 */
import { quoteCmdCommand, quoteForShell } from '../shell';
import {
  escapedPlaceholderAt,
  type Match,
  placeholderAt,
  type PlaceholderValues,
} from './placeholders';

/** Where a word ends outside quotes. */
const BOUNDARY = /[\s&|()]/;

/** Run a cmd.exe quoting step, turning its error into a render error. */
const guarded = (
  values: PlaceholderValues,
  match: Match,
  quote: () => string,
): string => {
  try {
    return quote();
  } catch (err) {
    throw values.error(match, (err as Error).message);
  }
};

/** A value inside `"…"`, or a render error where cmd.exe can't carry it. */
const inQuotes = (
  values: PlaceholderValues,
  match: Match,
  value: string,
  closes: boolean,
): string => {
  if (/["%\r\n]/.test(value))
    throw values.error(
      match,
      'cmd.exe cannot carry ", % or a line break inside "…"',
    );
  // Backslashes before a closing quote would escape it for the program's
  // argv parser: double them.
  return closes ? value.replace(/\\+$/, '$&$&') : value;
};

/**
 * Render a `cmd.exe` command string.
 *
 * @param command - The command as written.
 * @param values - The placeholder values.
 * @param shell - The shell (for {@link quoteForShell}).
 */
export const renderCmd = (
  command: string,
  values: PlaceholderValues,
  shell: string,
): string => {
  let out = '';
  let quoted = false;
  let nextIsCommand = true;
  let inWord = false;
  let commandWord = false;
  let wordStart = 0;
  // Note content at `at`: it starts a word unless one is open. Returns
  // whether the word is in command position, and where it starts.
  const content = (at: number) => {
    if (!inWord) {
      inWord = true;
      commandWord = nextIsCommand;
      nextIsCommand = false;
      wordStart = at;
    }
    return { command: commandWord, start: wordStart };
  };
  for (let i = 0; i < command.length;) {
    const escaped = escapedPlaceholderAt(command, i);
    const match = escaped ?? placeholderAt(command, i);
    if (match !== undefined) {
      const word = content(i);
      const end = i + match.text.length + (escaped ? 1 : 0);
      const after = command.charAt(end);
      if (escaped) out += match.text;
      else if (quoted)
        out += inQuotes(values, match, values.text(match), after === '"');
      else if (word.command) {
        if (word.start !== i || (after !== '' && !BOUNDARY.test(after)))
          throw values.error(
            match,
            'on cmd.exe, a placeholder in command position must be the whole word',
          );
        const value = values.text(match);
        out += guarded(values, match, () => quoteCmdCommand(value));
      } else {
        const value = values.text(match);
        out += guarded(values, match, () => quoteForShell(value, shell));
      }
      i = end;
      continue;
    }
    const c = command.charAt(i);
    if (!quoted && BOUNDARY.test(c)) {
      inWord = false;
      if (/[&|(]/.test(c)) nextIsCommand = true;
      out += c;
      i += 1;
      continue;
    }
    content(i);
    const step = !quoted && c === '^' ? 2 : 1;
    if (c === '"') quoted = !quoted;
    out += command.slice(i, i + step);
    i += step;
  }
  return out;
};
