/**
 * Whether this process can run an interactive `aws sso login` (#102): it
 * needs a terminal on stdin, and no CI environment.
 */
import type { ProcessEnv } from '@/src/core';

/**
 * Whether `env` marks a CI run: `CI` set to anything but empty, `0` or
 * `false` (case-insensitive).
 *
 * @param env - The environment to read.
 * @returns Whether it does.
 *
 * @internal
 */
export const isCiEnv = (env: ProcessEnv): boolean => {
  const ci = env.CI?.trim().toLowerCase();
  return ci !== undefined && ci !== '' && ci !== '0' && ci !== 'false';
};

/**
 * Why an interactive `aws sso login` can't run here, or `undefined` when it
 * can: it needs stdin to be a TTY and a run that is not CI. The login opens
 * a browser or prints a device code and polls until the code expires, so
 * without a person at a terminal it stalls the command for minutes; the
 * owner chose to skip it then, even where a person is present but stdin is
 * not a TTY (#102).
 *
 * @param stdin - The process's stdin (its `isTTY`).
 * @param env - The process environment.
 * @returns The reason, or `undefined`.
 *
 * @internal
 */
export const loginBlocker = (
  stdin: { isTTY?: boolean } = process.stdin,
  env: ProcessEnv = process.env,
): string | undefined => {
  if (isCiEnv(env)) return 'CI is set';
  if (stdin.isTTY !== true) return 'stdin is not a TTY';
  return undefined;
};
