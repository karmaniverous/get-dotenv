/**
 * Script lookup with arguments: `resolveScript` finds the script a command
 * names (whole input first, then the first word of a script that declares
 * params) and binds its arguments; pure, no I/O.
 */
import { tokenize } from '@/src/util';

import { ownScript } from './resolve';
import type { ScriptDef, ScriptsTable } from './types';

/**
 * What {@link resolveScript} found: a script with its bound params, or a
 * typed command (the input unchanged).
 *
 * @public
 */
export type ResolvedScript<TShell extends string | boolean = string | boolean> =
  | {
      /** The table entry, in its string or object form. */
      script: string | ScriptDef<TShell>;
      /** The bound params by name; `{}` for a script without params. */
      params: Record<string, string>;
    }
  | {
      /** The input, unchanged: not a script. */
      command: string | readonly string[];
    };

/**
 * Thrown by {@link resolveScript} when a script that declares params gets a
 * different number of arguments. The message names the script, the counts
 * and its usage (for example `deploy-preview <target>`), never an argument.
 *
 * @public
 */
export class ScriptUsageError extends Error {
  /** The script's name. */
  readonly script: string;
  /** The script's usage line, for example `deploy-preview <target>`. */
  readonly usage: string;

  /**
   * @param script - The script's name.
   * @param params - The params the script declares.
   * @param given - How many arguments it was given.
   */
  constructor(script: string, params: readonly string[], given: number) {
    const usage = [script, ...params.map((p) => `<${p}>`)].join(' ');
    const want = `${String(params.length)} argument${params.length === 1 ? '' : 's'}`;
    super(
      `script "${script}" takes ${want}, got ${String(given)}. Usage: ${usage}`,
    );
    this.name = 'ScriptUsageError';
    this.script = script;
    this.usage = usage;
  }
}

/** The params an entry declares (none for the string form). */
const declaredParams = (entry: string | ScriptDef) =>
  typeof entry === 'object' ? (entry.params ?? []) : [];

/**
 * Bind `args` to the params `entry` declares, or throw
 * {@link ScriptUsageError} when the counts differ.
 */
const bind = <TShell extends string | boolean>(
  name: string,
  entry: string | ScriptDef<TShell>,
  args: readonly string[],
): ResolvedScript<TShell> => {
  const params = declaredParams(entry);
  if (args.length !== params.length)
    throw new ScriptUsageError(name, params, args.length);
  return {
    script: entry,
    params: Object.fromEntries(params.map((p, i) => [p, args[i] ?? ''])),
  };
};

/**
 * Resolve a command against a scripts table, with arguments.
 *
 * The whole input (an argv array joined with spaces) is looked up first,
 * exactly as `resolveCommand` does. When it misses, the first word is
 * looked up, and it matches only a script that declares at least one param;
 * the remaining words are its arguments. The words of an argv array are its
 * items; a string is split with the shell-off tokenizer. Arguments bind to
 * the script's `params` in order, and their number must equal the number of
 * params, so a script that declares params and is named with none (a
 * whole-input match) fails too. Only the table's own keys are script names.
 *
 * @param scripts - Optional scripts table.
 * @param input - The command as typed: a string or argv.
 * @returns `{ script, params }` for a script, or `{ command }` (the input
 * unchanged) for a typed command.
 * @throws {@link ScriptUsageError} when a script that declares params gets a
 * different number of arguments.
 *
 * @public
 */
export const resolveScript = <TShell extends string | boolean>(
  scripts: ScriptsTable<TShell> | undefined,
  input: string | readonly string[],
): ResolvedScript<TShell> => {
  const whole = typeof input === 'string' ? input : input.join(' ');
  const exact = ownScript(scripts, whole);
  if (exact !== undefined) return bind(whole, exact, []);

  const [first, ...args] = typeof input === 'string' ? tokenize(input) : input;
  const entry = first === undefined ? undefined : ownScript(scripts, first);
  if (first === undefined || entry === undefined) return { command: input };
  if (declaredParams(entry).length === 0) return { command: input };
  return bind(first, entry, args);
};
