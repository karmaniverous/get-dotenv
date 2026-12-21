/**
 * Test support: an environment whose `PATH` has no directory holding
 * `pwsh.exe`, so on Windows the default shell is `powershell.exe` (Windows
 * PowerShell 5.1) even where pwsh is installed (D72, #111). Elsewhere the
 * environment is returned unchanged.
 */
import { isOnWindowsPath, windowsPathEntries } from '@/src/cliHost/findOnPath';

/**
 * A copy of `env` whose Windows `PATH` drops each directory holding
 * `pwsh.exe`; on other platforms, a plain copy.
 *
 * @param env - The environment to copy.
 */
export const windowsPowerShellEnv = (
  env: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv => {
  const next = { ...env };
  const key = Object.keys(next).find((k) => k.toUpperCase() === 'PATH');
  if (process.platform !== 'win32' || key === undefined) return next;
  next[key] = windowsPathEntries(next)
    .filter((dir) => !isOnWindowsPath('pwsh.exe', { PATH: dir }))
    .join(';');
  return next;
};
