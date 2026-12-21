/**
 * The `pkg` placeholder data: the parsed nearest `package.json` at or above
 * a directory. Reads the file system (synchronously, on first use).
 */
import fs from 'node:fs';
import path from 'node:path';

import { packageDirectorySync } from 'package-directory';

/**
 * A function that reads the nearest `package.json` at or above `cwd` when
 * first called and returns the same result after that: pass it as
 * `RenderData.pkg`, so a command without a `{{pkg.…}}` placeholder reads
 * nothing.
 *
 * @param cwd - The run directory.
 * @returns The reader. It returns `undefined` when no `package.json` is
 *   found, and throws when the file is not a JSON object.
 */
export const pkgReader = (
  cwd: string,
): (() => Record<string, unknown> | undefined) => {
  let read = false;
  let pkg: Record<string, unknown> | undefined;
  return () => {
    if (!read) {
      read = true;
      const dir = packageDirectorySync({ cwd });
      if (dir !== undefined) {
        const file = path.join(dir, 'package.json');
        const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf-8'));
        if (
          typeof parsed !== 'object' ||
          parsed === null ||
          Array.isArray(parsed)
        )
          throw new Error(`${file} is not a JSON object`);
        pkg = parsed as Record<string, unknown>;
      }
    }
    return pkg;
  };
};
