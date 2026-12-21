/**
 * D73: a script's or the batch plugin's `shell: true` follows the root shell
 * when one is named, through the shipped `getdotenv` host with real
 * children. `$0` is the shell's own name: /bin/sh when the root shell reaches
 * the entry, /bin/bash (the default) when it doesn't.
 */
import { describe, expect, it } from 'vitest';

import {
  argvs,
  config,
  files,
  isWin,
  run,
} from '@/test/support/render830Fixture';

describe('shell: true follows the root shell (D73)', () => {
  const withShellTrue = (extra: object) => ({
    ...files,
    'getdotenv.config.json': JSON.stringify({ ...config, ...extra }),
  });

  it.runIf(!isWin)(
    "a script's shell: true, through cmd and batch",
    async () => {
      const f = withShellTrue({
        scripts: {
          ...config.scripts,
          which: { cmd: 'node probe.mjs $0', shell: true },
        },
      });
      for (const args of [
        ['--shell', '/bin/sh', 'cmd', 'which'],
        ['--shell', '/bin/sh', 'batch', '-g', 'pkgA', 'which'],
      ])
        expect(argvs(await run(args, { files: f }))).toEqual([['/bin/sh']]);
      expect(argvs(await run(['cmd', 'which'], { files: f }))).toEqual([
        ['/bin/bash'],
      ]);
    },
  );

  it.runIf(!isWin)("batch's plugin shell: true", async () => {
    const f = withShellTrue({ plugins: { batch: { shell: true } } });
    const r = await run(
      ['--shell', '/bin/sh', 'batch', '-g', 'pkgA', '-c', 'node probe.mjs $0'],
      { files: f },
    );
    expect(argvs(r)).toEqual([['/bin/sh']]);
  });
});
