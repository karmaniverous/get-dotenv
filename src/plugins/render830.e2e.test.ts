/**
 * 8.3.0 Verification (#105): script arguments and `{{pkg/env/params}}`
 * placeholders through the shipped `getdotenv` host, with real children
 * (the baseline probe records each child's argv) and the platform's real
 * shells: bash on Linux; on Windows the default shell (`pwsh.exe` where it is
 * installed, as on CI, else `powershell.exe`) and `cmd.exe`.
 */
import { describe, expect, it } from 'vitest';

import { runCase } from '@/test/baseline/harness';
import type { CliCase } from '@/test/baseline/types';

import { osDefaultShell } from '../cliHost/shell';

const isWin = process.platform === 'win32';

// A value no shell may read: quotes, expansions, spaces, a trailing `\`.
const HOSTILE = 'it\'s "q" $HOME $(echo x) `echo y` %PATH% a  b \\';

const config = {
  scripts: {
    hello: 'node probe.mjs hello',
    node: 'node probe.mjs should-not-run',
    'deploy-preview': {
      cmd: 'node probe.mjs push HEAD:refs/heads/preview/{{params.target}}',
      params: ['target'],
      shell: true,
    },
    'run-tool': {
      cmd: '{{params.tool}} probe.mjs ran',
      params: ['tool'],
      shell: true,
    },
    'switch-release': 'node probe.mjs switch release/{{pkg.version}}',
  },
};

const files = {
  'package.json': JSON.stringify({
    name: 'fixture',
    private: true,
    type: 'module',
    version: '8.3.0',
    n: 3,
    b: true,
    scripts: { 'build:watch': 'w' },
  }),
  'getdotenv.config.json': JSON.stringify(config),
  '.env': 'APP=base\nX=a; echo b\n',
  'pkgA/package.json': JSON.stringify({ version: '1.0.0' }),
};

let seq = 0;
const run = (args: string[], extra: Partial<CliCase> = {}) =>
  runCase({
    kind: 'cli',
    group: 'getdotenv',
    host: 'getdotenv',
    id: `#105 e2e ${String(seq++)}`,
    source: '#105',
    args,
    files,
    ...extra,
    // Ambient, so dotenv expansion doesn't touch it.
    env: { HOSTILE, ...extra.env },
  });

type Run = Awaited<ReturnType<typeof run>>;

// On Windows the default shell is pwsh.exe where it is installed (as on CI)
// and powershell.exe otherwise (D72): PowerShell cases run under each.
// `shell` is the default each row must resolve (checked in the --debug case),
// so on CI the rows can't silently run the same shell.
const defaultShells: {
  name: string;
  extra: Partial<CliCase>;
  shell: string;
}[] = [
  {
    name: 'default shell',
    extra: {},
    // windows-latest has pwsh on PATH.
    shell: isWin && process.env.CI ? 'pwsh.exe' : osDefaultShell(),
  },
  ...(isWin
    ? [
        {
          name: 'powershell.exe default',
          extra: { windowsPowerShell: true },
          shell: 'powershell.exe',
        },
      ]
    : []),
];
const argvs = (r: Run) => (r.children ?? []).map((c) => c.argv);

describe('8.3.0 scripts with arguments (#105)', () => {
  it('a script name resolves exactly as in 8.2.1 through cmd and batch', async () => {
    expect(argvs(await run(['cmd', 'hello']))).toEqual([['hello']]);
    expect(argvs(await run(['batch', '-g', 'pkgA', 'hello']))).toEqual([
      ['hello'],
    ]);
  });

  it('input after a param-less script name runs as typed', async () => {
    const r = await run(['cmd', 'node', 'probe.mjs', '--noEmit']);
    expect(argvs(r)).toEqual([['--noEmit']]);
  });

  it.each([
    [['cmd', 'deploy-preview', 'bali']],
    [['deploy-preview', 'bali']],
    [['-c', 'deploy-preview bali']],
    [['batch', '-g', 'pkgA', '-c', 'deploy-preview bali']],
  ])('%j runs the script with its argument', async (args) => {
    expect(argvs(await run(args))).toEqual([
      ['push', 'HEAD:refs/heads/preview/bali'],
    ]);
  });

  it.each([
    [['cmd', 'deploy-preview']],
    [['cmd', 'deploy-preview', 'bali', 'extra']],
  ])('%j is a usage error: exit 1, nothing runs', async (args) => {
    const r = await run(args, { mode: 'child' });
    expect(r.exitCode).toBe(1);
    expect(r.children).toEqual([]);
    expect(r.stderr).toContain('deploy-preview <target>');
  });
});

describe('8.3.0 placeholders (#105)', () => {
  it('Go templates and {{pkg}} reach the child unchanged', async () => {
    const cmd =
      "node probe.mjs '{{.State.Status}}' '{{range .}}{{.title}}{{end}}' '{{json .}}' '{{pkg}}'";
    const want = [
      [
        '{{.State.Status}}',
        '{{range .}}{{.title}}{{end}}',
        '{{json .}}',
        '{{pkg}}',
      ],
    ];
    expect(argvs(await run(['-c', cmd]))).toEqual(want);
    expect(argvs(await run(['batch', '-g', 'pkgA', '-c', cmd]))).toEqual(want);
  });

  it('renders pkg, env and params; numbers and booleans as JSON; \\{{ escapes', async () => {
    const r = await run([
      '-c',
      "node probe.mjs {{pkg.version}} '{{ pkg.version }}' {{env.APP}} {{pkg.n}} {{pkg.b}} {{pkg.scripts.build:watch}} '\\{{pkg.version}}'",
    ]);
    expect(argvs(r)).toEqual([
      ['8.3.0', '8.3.0', 'base', '3', 'true', 'w', '{{pkg.version}}'],
    ]);
  });

  it.each([
    ['{{pkg.verison}}'],
    ['{{env.NOT_SET_ANYWHERE}}'],
    ['{{params.x}}'],
    ['{{pkg.scripts}}'],
  ])('%s is a render error: exit 1, nothing runs', async (placeholder) => {
    const r = await run(['-c', `node probe.mjs ${placeholder}`], {
      mode: 'child',
    });
    expect(r.exitCode).toBe(1);
    expect(r.children).toEqual([]);
    expect(r.stderr).toContain(`cannot render ${placeholder}`);
  });

  it('{{pkg.version}} with no package.json is a render error', async () => {
    const r = await run(['-c', 'node probe.mjs {{pkg.version}}'], {
      mode: 'child',
      files: { ...files, 'package.json': null },
    });
    expect(r.exitCode).toBe(1);
    expect(r.children).toEqual([]);
  });

  it('an empty value is one empty argument, with a shell and without', async () => {
    // Ambient: get-dotenv drops an empty dotenv value.
    const env = { EMPTY: '' };
    const args = ['cmd', 'node', 'probe.mjs', '{{env.EMPTY}}', 'z'];
    expect(argvs(await run(args, { env }))).toEqual([['', 'z']]);
    expect(argvs(await run(['-S', ...args], { env }))).toEqual([['', 'z']]);
  });

  it.runIf(isWin)('on Windows, {{env.path}} reads Path', async () => {
    const r = await run(['-S', 'cmd', 'node', 'probe.mjs', '{{env.path}}']);
    expect(argvs(r)[0]?.[0]).toMatch(/[\\/]/);
  });

  it.each(defaultShells)(
    'a hostile value is one literal argument wherever it sits ($name)',
    async ({ extra }) => {
      const sites = isWin
        ? // PowerShell: outside quotes, spliced, inside '…'.
          "node probe.mjs {{env.HOSTILE}} pre{{env.HOSTILE}}post '{{env.HOSTILE}}'"
        : 'node probe.mjs {{env.HOSTILE}} pre{{env.HOSTILE}}post \'{{env.HOSTILE}}\' "{{env.HOSTILE}}"';
      const want = isWin
        ? [HOSTILE, `pre${HOSTILE}post`, HOSTILE]
        : [HOSTILE, `pre${HOSTILE}post`, HOSTILE, HOSTILE];
      expect(argvs(await run(['-c', sites], extra))).toEqual([want]);
      // Shell off: a token is one argument.
      expect(
        argvs(
          await run(
            ['-S', '-c', 'node probe.mjs {{env.HOSTILE}} "x {{env.APP}}"'],
            extra,
          ),
        ),
      ).toEqual([[HOSTILE, 'x base']]);
    },
  );

  it.runIf(isWin)('cmd.exe carries the value outside quotes', async () => {
    const r = await run([
      '--shell',
      'cmd.exe',
      '-c',
      'node probe.mjs {{env.HOSTILE}}',
    ]);
    expect(argvs(r)).toEqual([[HOSTILE]]);
  });

  it('a message, a suffix and a path are one argument each', async () => {
    const r = await run([
      '-c',
      'node probe.mjs -m "Release {{pkg.version}}" {{pkg.version}}-rc release/{{pkg.version}}',
    ]);
    expect(argvs(r)).toEqual([
      ['-m', 'Release 8.3.0', '8.3.0-rc', 'release/8.3.0'],
    ]);
  });

  it('a placeholder in command position runs', async () => {
    expect(argvs(await run(['run-tool', 'node']))).toEqual([['ran']]);
  });

  it.runIf(isWin)(
    'cmd.exe runs a placeholder in command position',
    async () => {
      const r = await run(
        ['--shell', 'cmd.exe', '-c', '{{env.TOOL}} probe.mjs ran'],
        { files: { ...files, '.env': 'TOOL=node\n' } },
      );
      expect(argvs(r)).toEqual([['ran']]);
    },
  );

  it.runIf(isWin).each(defaultShells)(
    'the PowerShell render error fires ($name)',
    async ({ extra }) => {
      // Positionals: the -c value would be dotenv-expanded, dropping `$x`.
      const ps = await run(['cmd', 'node', 'probe.mjs', '$x{{env.APP}}'], {
        ...extra,
        mode: 'child',
      });
      expect(ps.exitCode).toBe(1);
      expect(ps.children).toEqual([]);
    },
  );

  // The documented names, without `.exe` (guides/shell.md).
  it.runIf(isWin).each(['pwsh', 'powershell'])(
    '--shell %s runs the command and renders for it',
    async (shell) => {
      const r = await run([
        '--shell',
        shell,
        '-c',
        'node probe.mjs {{env.HOSTILE}}',
      ]);
      expect(argvs(r)).toEqual([[HOSTILE]]);
    },
  );

  it.runIf(isWin)('the cmd.exe render error fires', async () => {
    const cmdExe = await run(
      ['--shell', 'cmd.exe', '-c', 'node probe.mjs "{{env.HOSTILE}}"'],
      { mode: 'child' },
    );
    expect(cmdExe.exitCode).toBe(1);
    expect(cmdExe.children).toEqual([]);
  });

  it.runIf(!isWin)(
    'joined positionals are one string: a value stays one argument',
    async () => {
      const r = await run(['cmd', 'node', 'probe.mjs', '{{env.X}}']);
      expect(argvs(r)).toEqual([['a; echo b']]);
    },
  );

  it('with the shell off each positional is one argument, and node -e argv is kept', async () => {
    expect(
      argvs(await run(['-S', 'cmd', 'node', 'probe.mjs', '{{env.X}}', 'y'])),
    ).toEqual([['a; echo b', 'y']]);
    const r = await run([
      '-S',
      'cmd',
      'node',
      '-e',
      'process.stdout.write(process.argv[1])',
      '{{env.APP}}',
    ]);
    expect(r.stdout).toContain('base');
  });
});

describe('8.3.0 batch per directory (#105)', () => {
  it('each directory renders its own pkg; one without uses the root package.json', async () => {
    const r = await run(['batch', '-g', 'pkgA pkgB', 'switch-release']);
    expect((r.children ?? []).map((c) => [c.cwd, c.argv])).toEqual([
      ['pkgA', ['switch', 'release/1.0.0']],
      ['pkgB', ['switch', 'release/8.3.0']],
    ]);
    // The header shows the command before rendering.
    expect(r.stdout).toContain(
      'CMD:   node probe.mjs switch release/{{pkg.version}}',
    );
  });

  it('a render error fails that directory with exit code 1', async () => {
    const r = await run(
      ['batch', '-g', 'pkgA pkgB', '-c', 'node probe.mjs {{pkg.name}}'],
      { mode: 'child' },
    );
    // pkgA's package.json has no name: it fails, and the run stops there.
    expect(r.exitCode).toBe(1);
    expect(r.children).toEqual([]);
    expect(r.stderr).toContain('cannot render {{pkg.name}}');
  });
});

describe('shell: true follows the root shell (D73)', () => {
  // `$0` is the shell's own name: /bin/sh when the root shell reaches the
  // entry, /bin/bash (the default) when it doesn't.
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

describe('8.3.0 logs (#105)', () => {
  it.each(defaultShells)(
    '--debug shows the command before rendering; GETDOTENV_DEBUG shows it rendered ($name)',
    async ({ extra, shell }) => {
      const r = await run(
        ['--debug', 'cmd', 'node', 'probe.mjs', '{{env.APP}}'],
        {
          ...extra,
          mode: 'child',
          env: { GETDOTENV_DEBUG: '1' },
        },
      );
      const out = `${r.stdout}\n${r.stderr}`;
      expect(out).toContain("'node probe.mjs {{env.APP}}'");
      // PowerShell quotes the rendered word: 'base'.
      expect(out).toMatch(/command: .node probe\.mjs '?base'?./);
      expect((r.bag as { shell?: unknown } | undefined)?.shell).toBe(shell);
    },
  );
});
