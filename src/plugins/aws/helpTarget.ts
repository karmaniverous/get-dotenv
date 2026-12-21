/**
 * Which command's help the parse in progress renders (#84), shared by the
 * aws `preSubcommand` guard and `ensureAwsSession`.
 */
import type { CommandUnknownOpts } from '@commander-js/extra-typings';

import { getRootCommand } from '@/src/cliHost';
import { helpTargetOf } from '@/src/cliHost/qualified/walk';

/**
 * The command whose help the parse in progress renders, if any: read from
 * the argv being parsed (the root's normalized `rawArgs`), not
 * `process.argv`, so a `-h` that belongs to a forwarded command or follows
 * `--` is not one (#84).
 *
 * @param command - Any command of the host.
 * @returns The help target, or `undefined` when no help is rendered.
 *
 * @internal
 */
export const parsedHelpTarget = (
  command: CommandUnknownOpts,
): CommandUnknownOpts | undefined => {
  const root = getRootCommand(command);
  const rawArgs = (root as unknown as { rawArgs?: string[] }).rawArgs ?? [];
  return helpTargetOf(root, rawArgs);
};
