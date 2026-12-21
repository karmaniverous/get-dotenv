/**
 * `runBatch` in-process (the forms tests in `forms.test.ts` run the CLI in a
 * child process, which coverage can't see): the request each form hands the
 * batch executor, and the usage error when there is nothing to run.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const execMock = vi.fn<(arg: Record<string, unknown>) => number>(() => 0);
vi.mock('./execShellCommandBatch', () => ({
  execShellCommandBatch: (arg: Record<string, unknown>) =>
    Promise.resolve(execMock(arg)),
}));

import { createCli } from '@/src/cli';
import { osDefaultShell } from '@/src/cliHost/shell';

import { batchPlugin } from './index';
import type { BatchPluginOptions } from './types';

const run = (args: string[], options: BatchPluginOptions = {}) =>
  createCli({
    importMetaUrl: import.meta.url,
    alias: 'test',
    compose: (p) => p.use(batchPlugin(options)),
  })(args);

const lastRequest = (): Record<string, unknown> => {
  expect(execMock).toHaveBeenCalledTimes(1);
  return (execMock.mock.calls[0] as [Record<string, unknown>])[0];
};

describe('runBatch', () => {
  beforeEach(() => {
    execMock.mockClear();
    process.exitCode = undefined;
  });

  it('batch -l X lists with X as extra globs and runs nothing', async () => {
    await run(['batch', '-g', 'pkgA', '-l', 'pkgB']);
    expect(lastRequest()).toMatchObject({ list: true, globs: 'pkgA pkgB' });
  });

  it('batch cmd -l with no command lists, with no extra globs', async () => {
    await run(['batch', '-g', 'pkgA', '-l', 'cmd']);
    expect(lastRequest()).toMatchObject({ list: true, globs: 'pkgA' });
  });

  it('positionals beat --command and keep their argv', async () => {
    await run(['batch', '-c', 'echo other', 'echo', 'mine']);
    expect(lastRequest()).toMatchObject({
      list: false,
      command: ['echo', 'mine'],
    });
  });

  it('positionals naming a script run the script with its shell', async () => {
    await run(['batch', 'build'], {
      scripts: { build: { cmd: 'npm run build', shell: '/bin/zsh' } },
    });
    expect(lastRequest()).toMatchObject({
      command: 'npm run build',
      shell: '/bin/zsh',
    });
  });

  it.each([
    [['--shell', '/bin/sh'], false, '/bin/sh'],
    [['--shell', '/bin/sh'], '/bin/zsh', '/bin/sh'],
    // No named root shell: true stays the OS default.
    [['--shell-off'], '/bin/zsh', true],
  ] as const)(
    "a script's shell: true follows the root shell %j, not the plugin shell %s (D73)",
    async (root, pluginShell, want) => {
      await run([...root, 'batch', 'w'], {
        shell: pluginShell,
        scripts: { w: { cmd: 'x', shell: true } },
      });
      expect(lastRequest()).toMatchObject({ command: 'x', shell: want });
    },
  );

  it('with the shell off, a node -e positional keeps its code as one token', async () => {
    await run(['batch', 'node', '-e', 'console.log(1)'], { shell: false });
    expect(lastRequest()).toMatchObject({
      command: ['node', '-e', 'console.log(1)'],
      shell: false,
    });
  });

  it.each([
    [['batch', 'deploy', 'bali']],
    [['batch', '-c', 'deploy bali']],
    [['batch', 'cmd', 'deploy', 'bali']],
  ])('%j passes the script and its bound params (#105)', async (args) => {
    await run(args, {
      scripts: {
        deploy: { cmd: 'echo {{params.t}}', params: ['t'], shell: true },
      },
    });
    expect(lastRequest()).toMatchObject({
      command: 'echo {{params.t}}',
      params: { t: 'bali' },
      // shell: true follows the root shell, here the OS default (D73).
      shell: osDefaultShell(),
    });
  });

  it('a typed command passes no params (#105)', async () => {
    await run(['batch', '-c', 'echo {{env.X}}']);
    expect(lastRequest()).toMatchObject({
      command: 'echo {{env.X}}',
      params: {},
    });
  });

  it('a script usage error fails the whole batch before any directory (#105)', async () => {
    const errors: string[] = [];
    const log = vi
      .spyOn(console, 'error')
      .mockImplementation((...a: unknown[]) => {
        errors.push(a.map(String).join(' '));
      });
    try {
      await run(['batch', 'deploy'], {
        scripts: { deploy: { cmd: 'echo {{params.t}}', params: ['t'] } },
      });
    } finally {
      log.mockRestore();
    }
    expect(execMock).not.toHaveBeenCalled();
    expect(errors.join('\n')).toContain('Usage: deploy <t>');
    expect(process.exitCode).toBe(1);
    process.exitCode = undefined;
  });

  it('passes the merged options bag, capture included', async () => {
    await run(['--capture', 'batch', 'echo', 'x']);
    expect(lastRequest().getDotenvCliOptions).toMatchObject({ capture: true });
  });

  it('a non-zero batch result becomes the exit code', async () => {
    execMock.mockImplementationOnce(() => 3);
    await run(['batch', 'echo', 'x']);
    expect(process.exitCode).toBe(3);
    process.exitCode = undefined;
  });

  it('no command and no --list is a usage error: logged, exit 1', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(((
      code?: number,
    ) => {
      throw new Error(`exit ${String(code)}`);
    }) as typeof process.exit);
    const errors: string[] = [];
    const log = vi
      .spyOn(console, 'error')
      .mockImplementation((...a: unknown[]) => {
        errors.push(a.map(String).join(' '));
      });
    try {
      // The runner's error boundary may catch the thrown sentinel.
      await run(['batch']).catch(() => undefined);
      expect(exit.mock.calls[0]).toEqual([1]);
    } finally {
      exit.mockRestore();
      log.mockRestore();
    }
    process.exitCode = undefined;
    expect(errors.join('\n')).toContain(
      'No command provided. Use --command or --list.',
    );
    expect(execMock).not.toHaveBeenCalled();
  });
});
