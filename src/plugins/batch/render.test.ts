/**
 * #105 (dev plan row 15): batch renders the command in each target
 * directory, with that directory's nearest `package.json` as `pkg`. A render
 * error fails that directory with exit code 1 (sequential runs stop, parallel
 * runs list it, `ignoreErrors` goes on); headers show the command as written.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const execMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('execa', () => ({
  execa: (...args: unknown[]) => execMock(...args),
}));

import { inFixture } from '@/test/support/fixtureCli';

import { execShellCommandBatch } from './execShellCommandBatch';
import type { ExecShellCommandBatchOptions } from './types';

const files = {
  'package.json': JSON.stringify({ version: '9.9.9' }),
  'a/package.json': JSON.stringify({ version: '1.0.0', only: 'a-only' }),
  'b/.keep': '',
};

const logger = () => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
});

type Log = ReturnType<typeof logger>;

const batch = (
  log: Log,
  opts: Partial<ExecShellCommandBatchOptions>,
): Promise<number> =>
  execShellCommandBatch({
    globs: 'a b',
    rootPath: './',
    shell: '/bin/bash',
    logger: log,
    ...opts,
  });

/** The spawned shell command (or argv) and cwd of each call. */
const spawns = () =>
  execMock.mock.calls.map((call) =>
    Array.isArray(call[1])
      ? {
          argv: [call[0], ...(call[1] as string[])],
          cwd: (call[2] as { cwd: string }).cwd,
        }
      : { command: call[0], cwd: (call[1] as { cwd: string }).cwd },
  );

const lines = (fn: Log['info']) => fn.mock.calls.map(([l]) => String(l));

beforeEach(() => {
  execMock.mockReset();
  execMock.mockResolvedValue({ exitCode: 0, stdout: '', stderr: '' });
});

describe('batch renders per directory (#105)', () => {
  it('each directory gets its own pkg; one without uses the root package.json', async () => {
    const log = logger();
    await inFixture(files, async () => {
      const code = await batch(log, {
        command: 'git switch release/{{pkg.version}}',
      });
      expect(code).toBe(0);
      expect(spawns().map((s) => [s.command, s.cwd])).toEqual([
        ['git switch release/1.0.0', expect.stringMatching(/[\\/]a$/)],
        ['git switch release/9.9.9', expect.stringMatching(/[\\/]b$/)],
      ]);
    });
    // The header shows the command as written.
    expect(lines(log.info)).toContain(
      'CMD:   git switch release/{{pkg.version}}',
    );
  });

  it('renders params and env; argv stays argv, each token quoted for the shell', async () => {
    process.env.GD_BATCH_X = 'a b';
    try {
      await inFixture(files, async () => {
        await batch(logger(), {
          command: ['echo', '{{params.t}}', '{{env.GD_BATCH_X}}'],
          params: { t: "it's" },
        });
      });
    } finally {
      delete process.env.GD_BATCH_X;
    }
    expect(spawns()[0]?.command).toBe(`echo 'it'\\''s' 'a b'`);
  });

  it('with the shell off, typed argv loses outer quotes but values stay verbatim', async () => {
    await inFixture(files, async () => {
      await batch(logger(), {
        command: ['node', "'x'", '{{params.v}}'],
        params: { v: '"v"' },
        shell: false,
      });
    });
    expect(spawns()[0]?.argv).toEqual(['node', 'x', '"v"']);
  });

  it('a render error fails that directory and stops a sequential run', async () => {
    const log = logger();
    await inFixture({ ...files, 'c/.keep': '' }, async () => {
      const code = await batch(log, {
        command: 'echo {{pkg.only}}',
        globs: 'a b c',
      });
      expect(code).toBe(1);
    });
    expect(spawns().map((s) => s.command)).toEqual(['echo a-only']);
    const errors = lines(log.error).join('\n');
    expect(errors).toContain(
      'cannot render {{pkg.only}} in command "echo {{pkg.only}}"',
    );
    expect(errors).toMatch(/[\\/]b failed \(exit code 1\); stopping\./);
  });

  it('with ignoreErrors, a sequential run goes on and succeeds', async () => {
    const log = logger();
    await inFixture({ ...files, 'c/.keep': '' }, async () => {
      const code = await batch(log, {
        command: 'echo {{pkg.only}}',
        globs: 'a b c',
        ignoreErrors: true,
      });
      expect(code).toBe(0);
    });
    expect(spawns()).toHaveLength(1);
    expect(lines(log.error).join('\n')).toContain('cannot render {{pkg.only}}');
  });

  it('a parallel run reports the directory in its failure summary', async () => {
    const log = logger();
    await inFixture(files, async () => {
      const code = await batch(log, {
        command: 'echo {{pkg.only}}',
        parallel: true,
      });
      expect(code).toBe(1);
    });
    expect(spawns().map((s) => s.command)).toEqual(['echo a-only']);
    const errors = lines(log.error).join('\n');
    expect(errors).toContain('cannot render {{pkg.only}}');
    expect(errors).toContain('1 of 2 directories failed:');
    expect(errors).toMatch(/[\\/]b \(exit code 1\)/);
  });

  it('list mode renders nothing', async () => {
    const log = logger();
    await inFixture(files, async () => {
      await batch(log, { command: 'echo {{pkg.nope}}', list: true });
    });
    expect(execMock).not.toHaveBeenCalled();
    expect(log.error).not.toHaveBeenCalled();
  });
});
