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
 * Whether an interactive login can run: stdin is a TTY and the run is not
 * CI. Otherwise `aws sso login` (inherited stdio, no timeout) could wait
 * forever, so login-on-demand is skipped.
 *
 * @param stdin - The process's stdin (its `isTTY`).
 * @param env - The process environment.
 * @returns Whether it can.
 *
 * @internal
 */
export const canLoginInteractively = (
  stdin: { isTTY?: boolean } = process.stdin,
  env: ProcessEnv = process.env,
): boolean => stdin.isTTY === true && !isCiEnv(env);
