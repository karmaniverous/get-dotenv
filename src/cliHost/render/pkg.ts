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
 *   found, and throws (on every call) when the file can't be read or is not
 *   a JSON object.
 */
export const pkgReader = (
  cwd: string,
): (() => Record<string, unknown> | undefined) => {
  let read = false;
  let pkg: Record<string, unknown> | undefined;
  let error: Error | undefined;
  return () => {
    if (!read) {
      read = true;
      const dir = packageDirectorySync({ cwd });
      if (dir !== undefined) {
        const file = path.join(dir, 'package.json');
        try {
          const text = fs.readFileSync(file, 'utf-8').replace(/^\uFEFF/, '');
          const parsed: unknown = JSON.parse(text);
          if (
            typeof parsed !== 'object' ||
            parsed === null ||
            Array.isArray(parsed)
          )
            throw new Error('it is not a JSON object');
          pkg = parsed as Record<string, unknown>;
        } catch (err) {
          // JSON.parse quotes part of the file; name the problem only.
          const problem =
            err instanceof SyntaxError
              ? 'it is not valid JSON'
              : (err as Error).message;
          error = new Error(`${file}: ${problem}`);
        }
      }
    }
    if (error !== undefined) throw error;
    return pkg;
  };
};
