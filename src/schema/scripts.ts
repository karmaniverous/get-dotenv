/**
 * Zod schemas for script tables: a script is a command string or an object
 * with `cmd`, an optional `shell` override and optional positional `params`.
 * Shared by the root config, the CLI options bag and plugin-scoped tables.
 */
import { z } from 'zod';

/**
 * Pattern a script param name must match: a letter or underscore, then
 * letters, digits or underscores.
 *
 * @public
 */
export const scriptParamNamePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * A script's positional param names, bound in order to the arguments that
 * follow the script's name. Each name matches
 * {@link scriptParamNamePattern} and appears once.
 *
 * @public
 */
export const scriptParamsSchema = z
  .array(
    z.string().regex(scriptParamNamePattern, {
      error: (issue) =>
        `param name ${JSON.stringify(issue.input)} must match ${scriptParamNamePattern.source}`,
    }),
  )
  .superRefine((names, ctx) => {
    const seen = new Set<string>();
    names.forEach((name, index) => {
      if (seen.has(name))
        ctx.addIssue({
          code: 'custom',
          message: `param name ${JSON.stringify(name)} is declared more than once`,
          path: [index],
        });
      seen.add(name);
    });
  });

/**
 * The object form of a script. Unknown keys are dropped, not refused, so a
 * table that carries extra keys (a `description`, say) still loads.
 *
 * @public
 */
export const scriptDefSchema = z.object({
  /** The command string to run. */
  cmd: z.string(),
  /** Shell override for this script (`false` for shell-off, string for a shell). */
  shell: z.union([z.string(), z.boolean()]).optional(),
  /** Positional param names, bound in order to the script's arguments. */
  params: scriptParamsSchema.optional(),
});

/**
 * A script entry: a command string, or the object form
 * ({@link scriptDefSchema}).
 *
 * @public
 */
export const scriptSchema = z.union([z.string(), scriptDefSchema], {
  error: 'a script is a command string or an object { cmd, shell?, params? }',
});

/**
 * A scripts table: script names mapped to {@link scriptSchema} entries. A
 * script name is one word: no whitespace, and not empty. Use it to validate a
 * plugin's own `scripts` table the same way the host validates the root one.
 *
 * @public
 */
export const scriptsTableSchema = z.record(
  z.string().regex(/^\S+$/),
  scriptSchema,
  {
    error: (issue) =>
      issue.code === 'invalid_key'
        ? `script name ${JSON.stringify(issue.input)}: a script name is one word, with no spaces`
        : undefined,
  },
);
