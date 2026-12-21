/**
 * #105 (dev plan row 14): `cmd`, the default command and the `-c` alias look
 * the command up with its arguments, render `pkg`, `env` and `params`
 * placeholders, and spawn the result. Usage and render errors exit 1 with
 * nothing run; `--debug` shows the command before rendering.
 */
import fs from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Capture child invocations without spawning: execa(command, opts) for a
// shell, execa(file, args, opts) with the shell off.
const execMock = vi.fn<(...args: unknown[]) => Promise<unknown>>();
vi.mock('execa', () => ({
  execa: (...args: unknown[]) => execMock(...args),
}));

import { createCli } from '@/src/cli';

import { cmdPlugin } from './index';

const version = (
  JSON.parse(fs.readFileSync('package.json', 'utf-8')) as { version: string }
).version;

const scripts = {
  hello: 'echo hello',
  tsc: 'tsc',
  'deploy-preview': {
    cmd: 'git push -f origin HEAD:refs/heads/preview/{{params.target}}',
    params: ['target'],
  },
  'eval-off': { cmd: 'node -e "console.log(""q"")"', shell: false },
  'show-off': {
    cmd: 'node args.js {{params.a}}',
    shell: false,
    params: ['a'],
  },
};

const run = async (args: string[]) => {
  await createCli({
    importMetaUrl: import.meta.url,
    alias: 'test',
    rootOptionDefaults: { scripts },
    compose: (p) =>
      p.use(
        cmdPlugin({ asDefault: true, optionAlias: '-c, --cmd <command...>' }),
      ),
  })([...args]);
};

/** The last spawn: `{ command }` through a shell, `{ file, args }` without. */
const lastSpawn = () => {
  const call = execMock.mock.calls.at(-1) ?? [];
  return Array.isArray(call[1])
    ? { file: call[0], args: call[1] as string[] }
    : { command: call[0] as string };
};

let errors: string[];

beforeEach(() => {
  execMock.mockReset();
  execMock.mockResolvedValue({ exitCode: 0, stdout: '', stderr: '' });
  process.exitCode = undefined;
  process.env.GD_RENDER_X = 'a; echo b';
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
    errors.push(a.map(String).join(' '));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.GD_RENDER_X;
  process.exitCode = undefined;
});

describe('cmd renders placeholders (#105)', () => {
  it.each([
    ['cmd', ['cmd', 'deploy-preview', 'bali']],
    ['the default command', ['deploy-preview', 'bali']],
    ['the alias', ['-c', 'deploy-preview bali']],
  ])('%s binds a script argument', async (_label, args) => {
    await run(args);
    // An object script without `shell` runs with the shell off.
    expect(lastSpawn()).toEqual({
      file: 'git',
      args: ['push', '-f', 'origin', 'HEAD:refs/heads/preview/bali'],
    });
  });

  it('runs a param-less script by its whole name, and other input as typed', async () => {
    await run(['cmd', 'hello']);
    expect(lastSpawn()).toEqual({ command: 'echo hello' });
    await run(['tsc', '--noEmit']);
    expect(lastSpawn()).toEqual({ command: 'tsc --noEmit' });
  });

  it.each([
    [['cmd', 'deploy-preview']],
    [['cmd', 'deploy-preview', 'bali', 'extra']],
    [['-c', 'deploy-preview']],
  ])('a wrong argument count is a usage error: %j', async (args) => {
    await run(args);
    expect(execMock).not.toHaveBeenCalled();
    expect(errors.join('\n')).toContain('Usage: deploy-preview <target>');
    expect(process.exitCode).toBe(1);
  });

  it('renders pkg and env, joining shell positionals as one string', async () => {
    // A POSIX shell, whatever the OS (nothing is spawned).
    await run([
      '--shell',
      '/bin/bash',
      'cmd',
      'echo',
      '{{pkg.version}}',
      '{{env.GD_RENDER_X}}',
    ]);
    expect(lastSpawn()).toEqual({
      command: `echo ${version} 'a; echo b'`,
    });
  });

  it('joins typed positionals as written for a shell (Decision 60)', async () => {
    await run(['cmd', 'echo', 'x  y', '&&', 'echo', 'z']);
    expect(lastSpawn()).toEqual({ command: 'echo x  y && echo z' });
  });

  it('keeps a typed positional with spaces as one argument with the shell off', async () => {
    await run(['-S', 'cmd', 'node', 'args.js', 'x  y']);
    expect(lastSpawn()).toEqual({ file: 'node', args: ['args.js', 'x  y'] });
  });

  it('leaves Go templates alone', async () => {
    await run(['-c', "docker inspect -f '{{.State.Status}}' {{pkg}} x"]);
    expect(lastSpawn()).toEqual({
      command: "docker inspect -f '{{.State.Status}}' {{pkg}} x",
    });
  });

  it('with the shell off, each positional is one argument, values verbatim', async () => {
    process.env.GD_RENDER_X = '"q"';
    await run(['-S', 'cmd', 'node', 'args.js', '{{env.GD_RENDER_X}}', "'t'"]);
    expect(lastSpawn()).toEqual({
      file: 'node',
      args: ['args.js', '"q"', 't'],
    });
  });

  it('a shell-off string is tokenized, then rendered', async () => {
    await run(['-S', '-c', 'node args.js "{{env.GD_RENDER_X}}" x']);
    expect(lastSpawn()).toEqual({
      file: 'node',
      args: ['args.js', 'a; echo b', 'x'],
    });
  });

  it('a shell-off script renders its params as arguments', async () => {
    await run(['show-off', 'two words']);
    expect(lastSpawn()).toEqual({
      file: 'node',
      args: ['args.js', 'two words'],
    });
  });

  it('keeps a Node eval as argv with the shell off', async () => {
    await run(['-S', '-c', 'node -e "console.log(""{{env.GD_RENDER_X}}"")"']);
    expect(lastSpawn()).toEqual({
      file: 'node',
      args: ['-e', 'console.log(""a; echo b"")'],
    });
  });

  it('a shell-off script is tokenized as before, never as a Node eval', async () => {
    await run(['eval-off']);
    expect(lastSpawn()).toEqual({
      file: 'node',
      args: ['-e', 'console.log("q")'],
    });
  });

  it('a render error names the command and placeholder and runs nothing', async () => {
    await run(['cmd', 'echo', '{{pkg.verison}}']);
    expect(execMock).not.toHaveBeenCalled();
    expect(errors.join('\n')).toContain(
      'cannot render {{pkg.verison}} in command "echo {{pkg.verison}}"',
    );
    expect(process.exitCode).toBe(1);
  });

  it('--debug shows the command before rendering', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'debug').mockImplementation((...a: unknown[]) => {
      lines.push(a.map(String).join(' '));
    });
    await run(['--debug', 'cmd', 'echo', '{{env.GD_RENDER_X}}']);
    expect(lines.join('\n')).toContain("'echo {{env.GD_RENDER_X}}'");
    expect(lines.join('\n')).not.toContain('a; echo b');
  });
});
