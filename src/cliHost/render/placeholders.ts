/**
 * Placeholder grammar and values for `renderCommand`: matching
 * `{{pkg.…}}`, `{{env.…}}` and `{{params.…}}`, the `\{{` escape, and turning
 * a placeholder into its text or a {@link RenderError}. Pure, no I/O.
 */
import { buildSpawnEnv } from '../spawnEnv';

/**
 * What a command's placeholders read: `pkg` (the nearest `package.json`, or
 * a function that reads it on first use), `env` (the child's environment)
 * and `params` (a script's bound params).
 *
 * @public
 */
export interface RenderData {
  /**
   * The parsed nearest `package.json`, or a function returning it (called
   * only when the command uses a `{{pkg.…}}` placeholder, at most once per
   * render). `undefined` when there is none.
   */
  pkg?:
    | Record<string, unknown>
    | (() => Record<string, unknown> | undefined)
    | undefined;
  /** The child's environment. */
  env: Record<string, string | undefined>;
  /** The bound script params; `{}` (or absent) for a typed command. */
  params?: Record<string, string> | undefined;
}

/**
 * Thrown by `renderCommand` when a placeholder has no value it can render,
 * or when the shell can't carry its value where it sits. The message names
 * the command as written and the placeholder, never a value.
 *
 * @public
 */
export class RenderError extends Error {
  /** The placeholder as written, for example `{{pkg.version}}`. */
  readonly placeholder: string;

  /**
   * @param command - The command as written.
   * @param placeholder - The placeholder as written.
   * @param reason - Why it can't be rendered.
   */
  constructor(command: string, placeholder: string, reason: string) {
    super(
      `cannot render ${placeholder} in command ${JSON.stringify(command)}: ${reason}`,
    );
    this.name = 'RenderError';
    this.placeholder = placeholder;
  }
}

// `{{`, optional spaces, a root, one or more `.key`, optional spaces, `}}`.
// A key is any run of characters other than whitespace, `.`, `{` and `}`.
const PLACEHOLDER = /\{\{[ \t]*(pkg|env|params)((?:\.[^\s.{}]+)+)[ \t]*\}\}/y;

/** A placeholder found at a position in the command. */
export interface Match {
  /** The placeholder as written. */
  text: string;
  /** Its root. */
  root: 'pkg' | 'env' | 'params';
  /** Its keys, in order. */
  keys: string[];
}

/**
 * The placeholder that starts at `at`, if any.
 *
 * @param command - The command.
 * @param at - The position to look at.
 */
export const placeholderAt = (
  command: string,
  at: number,
): Match | undefined => {
  PLACEHOLDER.lastIndex = at;
  const m = PLACEHOLDER.exec(command);
  if (m === null) return undefined;
  const [text, root = '', path = ''] = m;
  return {
    text,
    root: root as Match['root'],
    keys: path.slice(1).split('.'),
  };
};

/**
 * The placeholder escaped with `\{{` at `at`: the backslash is dropped and
 * the placeholder is kept as written. A backslash before any other `{{` is
 * ordinary text.
 *
 * @param command - The command.
 * @param at - The position of the backslash.
 */
export const escapedPlaceholderAt = (
  command: string,
  at: number,
): Match | undefined =>
  command.charAt(at) === '\\' ? placeholderAt(command, at + 1) : undefined;

/** The value of `key` on `from`: own keys of objects (and arrays) only. */
const child = (from: unknown, key: string): unknown =>
  typeof from === 'object' && from !== null && Object.hasOwn(from, key)
    ? (from as Record<string, unknown>)[key]
    : undefined;

/**
 * The value of `key` in the child's environment as {@link buildSpawnEnv}
 * builds it (undefined dropped; on Windows, case variants collapsed, `HOME`
 * and `TMP`/`TEMP` filled in; on POSIX, `TMPDIR`). On Windows the key
 * matches without regard to case.
 */
const envValue = (env: NodeJS.ProcessEnv, key: string): unknown => {
  if (process.platform !== 'win32') return child(env, key);
  const lower = key.toLowerCase();
  const found = Object.keys(env).find((k) => k.toLowerCase() === lower);
  return found === undefined ? undefined : env[found];
};

// Characters that change how a shell reads the text around them. An escaped
// placeholder is written as is, so it must hold none of them.
const LITERAL_UNSAFE = /['"`$%#\\\u2018-\u201E]/;

/**
 * Turns placeholders into their text for one command, reading `pkg` at most
 * once.
 */
export class PlaceholderValues {
  private pkgRead = false;
  private pkg: Record<string, unknown> | undefined;
  private pkgError: string | undefined;
  private spawnEnv: NodeJS.ProcessEnv | undefined;

  /**
   * @param command - The command as written (for error messages).
   * @param data - The placeholder data.
   */
  constructor(
    readonly command: string,
    private readonly data: RenderData,
  ) {}

  /**
   * A placeholder's text: a string as is, a number or boolean as JSON.
   *
   * @param match - The placeholder.
   * @throws {@link RenderError} for a missing value, `null`, an array or an
   * object.
   */
  text(match: Match): string {
    const [first = '', ...rest] = match.keys;
    let value: unknown;
    if (match.root === 'pkg') {
      const pkg = this.readPkg();
      if (this.pkgError !== undefined)
        throw this.error(match, `package.json can't be read: ${this.pkgError}`);
      if (pkg === undefined)
        throw this.error(match, 'there is no package.json');
      value = child(pkg, first);
    } else if (match.root === 'env') {
      this.spawnEnv ??= buildSpawnEnv(this.data.env);
      value = envValue(this.spawnEnv, first);
    } else value = child(this.data.params ?? {}, first);
    value = rest.reduce(child, value);

    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean')
      return JSON.stringify(value);
    if (value === undefined) throw this.error(match, 'it has no value');
    throw this.error(match, 'its value is not a string, number or boolean');
  }

  /**
   * An escaped placeholder's text, written as is into a shell command.
   *
   * @param match - The escaped placeholder.
   * @throws {@link RenderError} when it holds a quote, backtick, `$`, `%`,
   * `#` or backslash, which would change how the shell reads what follows.
   */
  literal(match: Match): string {
    if (LITERAL_UNSAFE.test(match.text))
      throw this.error(
        match,
        'an escaped placeholder written into a shell command must not hold a quote, backtick, $, %, # or backslash',
      );
    return match.text;
  }

  /**
   * A {@link RenderError} for `match`.
   *
   * @param match - The placeholder.
   * @param reason - Why it can't be rendered.
   */
  error(match: Match, reason: string): RenderError {
    return new RenderError(this.command, match.text, reason);
  }

  private readPkg(): Record<string, unknown> | undefined {
    if (!this.pkgRead) {
      const { pkg } = this.data;
      try {
        this.pkg = typeof pkg === 'function' ? pkg() : pkg;
      } catch (err) {
        this.pkgError = (err as Error).message;
      }
      this.pkgRead = true;
    }
    return this.pkg;
  }
}

/**
 * Render one argv token: each placeholder's text goes in as is, and an
 * escaped placeholder loses its backslash.
 *
 * @param token - The token.
 * @param values - The placeholder values.
 */
export const renderToken = (token: string, values: PlaceholderValues) => {
  let out = '';
  for (let i = 0; i < token.length;) {
    const escaped = escapedPlaceholderAt(token, i);
    const match = escaped ?? placeholderAt(token, i);
    if (match !== undefined) {
      out += escaped ? match.text : values.text(match);
      i += match.text.length + (escaped ? 1 : 0);
    } else {
      out += token.charAt(i);
      i += 1;
    }
  }
  return out;
};
