/**
 * Test support: the fixture project and runner of the 8.3.0 end-to-end
 * tests (#105, D72, D73): a scripts config, a package.json, a dotenv file,
 * a hostile value, and `run`, which runs the shipped `getdotenv` host
 * through the baseline harness with real children.
 */
import { osDefaultShell } from '@/src/cliHost/shell';
import { runCase } from '@/test/baseline/harness';
import type { CliCase } from '@/test/baseline/types';

export const isWin = process.platform === 'win32';

// A value no shell may read: quotes, expansions, spaces, a trailing `\`.
export const HOSTILE = 'it\'s "q" $HOME $(echo x) `echo y` %PATH% a  b \\';

export const config = {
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

export const files = {
  'package.json': JSON.stringify({
    name: 'fixture',
    private: true,
    type: 'module',
    // Never the package's own version: test/baseline/normalize.ts rewrites
    // that to <VERSION>.
    version: '3.1.4',
    n: 3,
    b: true,
    scripts: { 'build:watch': 'w' },
  }),
  'getdotenv.config.json': JSON.stringify(config),
  '.env': 'APP=base\nX=a; echo b\n',
  'pkgA/package.json': JSON.stringify({ version: '1.0.0' }),
};

let seq = 0;
export const run = (args: string[], extra: Partial<CliCase> = {}) =>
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

export type Run = Awaited<ReturnType<typeof run>>;

// On Windows the default shell is pwsh.exe where it is installed (as on CI)
// and powershell.exe otherwise (D72): PowerShell cases run under each.
// `shell` is the default each row must resolve (checked in the --debug case),
// so on CI the rows can't silently run the same shell.
export const defaultShells: {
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
export const argvs = (r: Run) => (r.children ?? []).map((c) => c.argv);
