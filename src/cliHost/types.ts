import type { Command } from '@commander-js/extra-typings';

import type { GetDotenvOptions, ProcessEnv } from '@/src/core';
import type { DotenvProvenance } from '@/src/env';

/**
 * Minimal root options shape shared by CLI and generator layers.
 * Keep keys optional to respect exactOptionalPropertyTypes semantics.
 *
 * @public
 */
export interface RootOptionsShape {
  /** Target environment (dotenv-expanded). */
  env?: string;
  /** Explicit variable overrides (dotenv-expanded). */
  vars?: string;
  /** Command to execute (dotenv-expanded). */
  command?: string;
  /** Output path for the consolidated environment file (dotenv-expanded). */
  outputPath?: string;

  /**
   * Shell execution strategy.
   * - `true`: use default OS shell.
   * - `false`: use plain execution (no shell).
   * - string: use specific shell path.
   */
  shell?: string | boolean;
  /** Whether to load variables into `process.env`. */
  loadProcess?: boolean;
  /** Exclude all variables from loading. */
  excludeAll?: boolean;
  /** Exclude dynamic variables. */
  excludeDynamic?: boolean;
  /** Exclude environment-specific variables. */
  excludeEnv?: boolean;
  /** Exclude global variables. */
  excludeGlobal?: boolean;
  /** Exclude private variables. */
  excludePrivate?: boolean;
  /** Exclude public variables. */
  excludePublic?: boolean;
  /** Enable console logging of loaded variables. */
  log?: boolean;
  /** Enable debug logging to stderr. */
  debug?: boolean;
  /** Capture child process stdio (useful for tests/CI). */
  capture?: boolean;
  /** Fail on validation errors (schema/requiredKeys). */
  strict?: boolean;
  // Diagnostics
  /** Enable presentation-time redaction of secret-like keys. */
  redact?: boolean;
  /** Enable entropy warnings for high-entropy values. */
  warnEntropy?: boolean;
  /** Entropy threshold (bits/char) for warnings (default 3.8). */
  entropyThreshold?: number;
  /** Minimum string length to check for entropy (default 16). */
  entropyMinLength?: number;
  /**
   * Regex patterns for keys to exclude from entropy checks. They extend the
   * built-in whitelist: the resolved bag holds the built-in patterns plus
   * these.
   */
  entropyWhitelist?: ReadonlyArray<string>;
  /**
   * Additional regex patterns for keys to redact (`--redact-pattern`):
   * they add to the built-in patterns.
   */
  redactPatterns?: string[];

  /** Default target environment when not specified. */
  defaultEnv?: string;
  /** Env var name in global dotenv files that specifies the default environment. */
  defaultEnvKey?: string;
  /** Token indicating a dotenv file (default: ".env"). */
  dotenvToken?: string;
  /** Path to dynamic variables module (default: undefined). */
  dynamicPath?: string;

  // Diagnostics: --trace [keys...]; true = all keys, string[] = selected keys
  /**
   * Emit diagnostics for child env composition.
   * - `true`: trace all keys.
   * - `string[]`: trace selected keys.
   */
  trace?: boolean | string[];

  /** Paths to search for dotenv files (space-delimited string or array). */
  paths?: string | string[];
  /** Delimiter for paths string (default: space). */
  pathsDelimiter?: string;
  /** Regex pattern for paths delimiter. */
  pathsDelimiterPattern?: string;
  /** Token indicating private variables (default: "local"). */
  privateToken?: string;
  /** Delimiter for vars string (default: space). */
  varsDelimiter?: string;
  /** Regex pattern for vars delimiter. */
  varsDelimiterPattern?: string;
  /**
   * Assignment operator for vars (default: "="). Each pair is split at its
   * first assignor, so `A=b=c` sets `A` to `b=c`.
   */
  varsAssignor?: string;
  /** Regex pattern for vars assignment operator (its first match splits). */
  varsAssignorPattern?: string;

  // Scripts table (string or { cmd, shell?, params? })
  /** Table of named scripts for execution. */
  scripts?: ScriptsTable;
  // Logger is intentionally omitted here; it is not round-tripped into env.
}

/**
 * Definition for a single script entry.
 */
export interface ScriptDef<TShell extends string | boolean = string | boolean> {
  /** The command string to execute. */
  cmd: string;
  /**
   * Shell for this script: `false` for none, `true` for the root shell (the
   * OS default unless one is named), or a shell path or name. When omitted,
   * the script runs with the shell off.
   */
  shell?: TShell | undefined;
  /**
   * Positional param names. The arguments after the script's name bind to
   * them in order, and their number must equal the number of params; each
   * name is available to the command as `{{params.<name>}}`.
   */
  params?: string[] | undefined;
}

/**
 * Scripts table shape: each key is a one-word script name, each value a
 * command string or a {@link ScriptDef}. The command may use the
 * `{{pkg.…}}`, `{{env.…}}` and `{{params.…}}` placeholders, rendered when it
 * runs.
 */
export type ScriptsTable<TShell extends string | boolean = string | boolean> =
  Record<string, string | ScriptDef<TShell>>;

/**
 * Identity helper to define a scripts table while preserving a concrete TShell
 * type parameter in downstream inference.
 */
export const defineScripts =
  <TShell extends string | boolean>() =>
  <T extends ScriptsTable<TShell>>(t: T) =>
    t;
/**
 * Commander command augmented with a typed opts() and an options bag
 * for nested subcommands to inherit.
 */
export type CommandWithOptions<TOptions> = Command & {
  /**
   * Retrieve the parsed local options for this command, typed as a partial
   * of the generic options shape.
   */
  opts(): Partial<TOptions>;
  /**
   * Merged root options bag persisted on the root host and propagated to
   * subcommands for nested flows. This allows child actions to access the
   * unified defaults and flags for the current invocation.
   */
  getDotenvCliOptions?: TOptions;
};

/**
 * Per-invocation context shared with plugins and actions.
 *
 * @public
 */
export interface GetDotenvCliCtx<
  TOptions extends GetDotenvOptions = GetDotenvOptions,
> {
  /**
   * Effective environment name after resolution (explicit -e \> defaultEnvKey \> defaultEnv).
   */
  env?: string;
  /**
   * Fully resolved option bag used to compute this context.
   */
  optionsResolved: TOptions;
  /**
   * Final composed dotenv environment for this invocation.
   */
  dotenv: ProcessEnv;
  /**
   * Dotenv provenance history for {@link GetDotenvCliCtx.dotenv}.
   *
   * Descriptor-only: does not include value payloads.
   */
  dotenvProvenance: DotenvProvenance;
  /**
   * Optional runtime plugin state bag. Plugins may publish non-sensitive metadata here.
   */
  plugins?: Record<string, unknown>;
  /**
   * Per-plugin validated configuration slices keyed by realized mount path.
   */
  pluginConfigs?: Record<string, unknown>;
}

/**
 * Options for branding the CLI.
 *
 * @public
 */
export interface BrandOptions {
  /** CLI name. */
  name?: string;
  /** CLI description. */
  description?: string;
  /** CLI version string. */
  version?: string;
  /**
   * The host module's `import.meta.url`. Its package root (the nearest
   * `package.json` above it) supplies the version when `version` is omitted,
   * and becomes the host root: the package whose `getdotenv.config.*` is the
   * packaged config layer (Decision 23).
   */
  importMetaUrl?: string;
  /** Custom help header text. */
  helpHeader?: string;
}

/**
 * Options for constructing a `GetDotenvCli` host directly.
 *
 * @public
 */
export interface GetDotenvCliHostOptions {
  /**
   * The host module's `import.meta.url`. Its package root (the nearest
   * `package.json` above it) is the host root, whose `getdotenv.config.*` is
   * the packaged config layer. When omitted (and `brand()` gives none), the
   * host root is get-dotenv's own package root. When the host root is the
   * project root, the packaged layer is skipped.
   */
  importMetaUrl?: string;
}
