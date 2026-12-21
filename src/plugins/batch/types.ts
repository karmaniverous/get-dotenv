/**
 * Types and the Zod config schema for the batch plugin: factory options,
 * glob and execution options, the parent's flags, and the default
 * concurrency. No IO.
 */
import os from 'os';
import { z } from 'zod';

import { type ScriptsTable, scriptsTableSchema } from '@/src/cliHost';
import type { Logger, ProcessEnv } from '@/src/core';

/**
 * Default concurrency limit for parallel batch execution.
 * Uses `os.availableParallelism()` when available, otherwise falls back to CPU count.
 */
export const defaultConcurrency: number =
  typeof os.availableParallelism === 'function'
    ? os.availableParallelism()
    : os.cpus().length;

/**
 * Options provided to the batch plugin factory.
 *
 * @public
 */
export interface BatchPluginOptions {
  /**
   * Scripts table used to resolve command names and optional per-script shell overrides.
   */
  scripts?: ScriptsTable;
  /**
   * Global shell preference for batch execution; overridden by per-script shell when present.
   * `true` means the root shell (the OS default unless one is named).
   */
  shell?: string | boolean;
}

/**
 * Options for discovering batch working directories from a root path and globs.
 *
 * @public
 */
export interface BatchGlobPathsOptions {
  /**
   * Space-delimited glob patterns relative to {@link BatchGlobPathsOptions.rootPath}.
   * Each pattern is resolved using posix-style separators and must resolve to
   * directories (files are ignored).
   */
  globs: string;
  /**
   * Logger used for user-facing messages (errors, headings, and listings).
   */
  logger: Logger;
  /**
   * When true, resolve the batch root from the nearest package directory
   * instead of the current working directory.
   */
  pkgCwd?: boolean;
  /**
   * Path to the batch root directory, resolved from the current working directory
   * (or package directory when {@link BatchGlobPathsOptions.pkgCwd} is true).
   */
  rootPath: string;
}

/**
 * Arguments for `execShellCommandBatch` — batch execution over discovered working directories.
 *
 * @public
 */
export interface ExecShellCommandBatchOptions {
  /**
   * Command to execute. A string is interpreted according to the shell preference;
   * an array is treated as argv for shell‑off execution.
   */
  command?: string | string[];
  /**
   * A script's bound params, which its `{{params.…}}` placeholders read;
   * `{}` (or absent) for a typed command. The command is rendered in each
   * target directory, with that directory's `package.json` as `pkg`.
   */
  params?: Record<string, string>;
  /**
   * Maximum number of concurrent executions when {@link ExecShellCommandBatchOptions.parallel} is true.
   * Defaults to {@link defaultConcurrency}.
   */
  concurrency?: number;
  /**
   * Merged root CLI options bag (JSON‑serializable) forwarded for nested composition
   * by downstream executors. Used to compute child overlays deterministically.
   */
  getDotenvCliOptions?: Record<string, unknown>;
  /**
   * Composed dotenv environment (string | undefined values) to inject into each child.
   */
  dotenvEnv?: ProcessEnv;
  /**
   * Space‑delimited patterns used to discover target working directories.
   */
  globs: string;
  /**
   * When true, continue processing remaining paths after a command error.
   */
  ignoreErrors?: boolean;
  /**
   * When true, list matched directories without executing a command.
   */
  list?: boolean;
  /**
   * Logger used for headings, listings, and diagnostics.
   */
  logger: Logger;
  /**
   * When true, execute commands across discovered directories in parallel.
   * Output is buffered per-directory and printed in discovery order.
   */
  parallel?: boolean;
  /**
   * Resolve the batch root from the nearest package directory instead of CWD.
   */
  pkgCwd?: boolean;
  /**
   * Root path (relative to CWD or package directory) for resolving globs.
   */
  rootPath: string;
  /**
   * Shell to use when executing the command. A string selects a specific shell,
   * `false` disables the shell (plain execution), and `URL` mirrors executor options.
   */
  shell: string | boolean | URL;
}

/**
 * Flags parsed at the batch parent command level (shared between invoker paths).
 *
 * @public
 */
export interface BatchParentInvokerFlags {
  /** Command to execute. */
  command?: string;
  /** Maximum concurrent executions in parallel mode. */
  concurrency?: number;
  /** Space-delimited glob patterns. */
  globs?: string;
  /** List directories without executing. */
  list?: boolean;
  /** Ignore errors and continue. */
  ignoreErrors?: boolean;
  /** Execute commands in parallel across directories. */
  parallel?: boolean;
  /** Use package directory as root. */
  pkgCwd?: boolean;
  /** Root path for discovery. */
  rootPath?: string;
}

/**
 * Options parsed for the batch "cmd" subcommand.
 * Currently empty; reserved for future extension.
 *
 * @public
 */

export interface BatchCmdSubcommandOptions {}

/**
 * Zod schema for batch plugin configuration.
 */
export const batchPluginConfigSchema = z.object({
  /** Maximum concurrent executions in parallel mode. */
  concurrency: z.number().int().positive().optional(),
  /** Optional scripts table scoped to the batch plugin. */
  scripts: scriptsTableSchema.optional(),
  /** Optional default shell for batch execution (overridden by per-script shell when present). */
  shell: z.union([z.string(), z.boolean()]).optional(),
  /** Root path for discovery, relative to CWD (or package root when pkgCwd is true). */
  rootPath: z.string().optional(),
  /** Space-delimited glob patterns used to discover directories. */
  globs: z.string().optional(),
  /** Execute commands in parallel across discovered directories. */
  parallel: z.boolean().optional(),
  /** When true, resolve the batch root from the nearest package directory. */
  pkgCwd: z.boolean().optional(),
});

/**
 * Batch plugin configuration object.
 */
export type BatchPluginConfig = z.infer<typeof batchPluginConfigSchema>;
