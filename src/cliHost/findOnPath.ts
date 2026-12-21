/**
 * Whether an executable is on a Windows `PATH`: reads the `PATH` entries of
 * an environment and checks each directory for the file, with no spawn.
 * Used to pick the Windows default shell.
 */
import { lstatSync } from 'node:fs';
import path from 'node:path';

/** Whether `file` names something that is not a directory. */
export type FileExists = (file: string) => boolean;

// `lstat`, not `stat`: an app execution alias (the Microsoft Store pwsh in
// `WindowsApps`) is a reparse point that `stat` can't follow.
const fileExists: FileExists = (file) => {
  const stats = lstatSync(file, { throwIfNoEntry: false });
  return stats !== undefined && !stats.isDirectory();
};

/**
 * The directories on a Windows `PATH`, in order. The variable's name is
 * matched without case (`Path` on Windows), entries are split on `;`, and
 * empty entries and the quotes around an entry are dropped.
 *
 * @param env - The environment to read.
 */
export const windowsPathEntries = (env: NodeJS.ProcessEnv): string[] => {
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  const value = key === undefined ? '' : (env[key] ?? '');
  return value
    .split(';')
    .map((entry) => entry.trim().replace(/^"(.*)"$/, '$1'))
    .filter((entry) => entry !== '');
};

/**
 * Whether `file` (a name with its extension, such as `pwsh.exe`) is in a
 * directory on the Windows `PATH` of `env`.
 *
 * @param file - The executable's file name.
 * @param env - The environment whose `PATH` to search.
 * @param exists - The file check (a test seam; defaults to `lstat`).
 */
export const isOnWindowsPath = (
  file: string,
  env: NodeJS.ProcessEnv,
  exists: FileExists = fileExists,
): boolean =>
  windowsPathEntries(env).some((dir) => exists(path.join(dir, file)));
