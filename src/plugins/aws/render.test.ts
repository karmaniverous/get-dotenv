/**
 * #105 (dev plan row 16): the aws forward renders its argv. `env` is the
 * environment before the session, so `{{env.AWS_SECRET_ACCESS_KEY}}` renders
 * the pre-session value (or fails when there was none) while the child still
 * gets the session's credentials. The plugin's own AWS CLI calls are not
 * rendered. The AWS CLI is stubbed: nothing reaches AWS.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runFixtureCli } from '../../../test/support/fixtureCli';
import { awsPlugin } from '.';

type Env = Record<string, string | undefined>;

let probeAnswers: Record<string, string> = {};
const probes: string[][] = [];
const forwards: Array<{
  argv: string[];
  env: Env;
  verbatim: unknown;
  shell: unknown;
}> = [];

vi.mock('../../cliHost/exec', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    runCommandResult: (argv: string[]) => {
      probes.push([...argv]);
      const stdout = probeAnswers[argv.join(' ')];
      return Promise.resolve(
        stdout === undefined
          ? { exitCode: 1, stdout: '', stderr: 'stub' }
          : { exitCode: 0, stdout, stderr: '' },
      );
    },
    runCommand: (
      argv: string[],
      shell: unknown,
      opts: { env?: Env; verbatimArgs?: boolean },
    ) => {
      forwards.push({
        shell,
        argv: [...argv],
        env: { ...(opts.env ?? {}) },
        verbatim: opts.verbatimArgs,
      });
      return Promise.resolve(0);
    },
  };
});

// runFixtureCli restores process.exitCode: record what the forward set.
const exitCodes: number[] = [];
vi.mock('@/src/cliHost/exitCode', () => ({
  propagateExitCode: (code: number) => {
    exitCodes.push(code);
  },
}));

const CREDS = JSON.stringify({
  AccessKeyId: 'exported-id',
  SecretAccessKey: 'exported-secret',
});

const run = (args: string[], env: string) =>
  runFixtureCli(
    ['-S', ...args],
    { '.env': env },
    { compose: (p) => p.use(awsPlugin()) },
  );

// Ambient credentials (a developer's or CI's) would be the pre-session value.
const AMBIENT = ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_PROFILE'];
let saved: Env = {};

beforeEach(() => {
  probeAnswers = {
    'aws configure export-credentials --profile p --format process': CREDS,
  };
  probes.length = 0;
  forwards.length = 0;
  exitCodes.length = 0;
  process.exitCode = undefined;
  saved = Object.fromEntries(AMBIENT.map((k) => [k, process.env[k]]));
  for (const k of AMBIENT) Reflect.deleteProperty(process.env, k);
});

afterEach(() => {
  for (const [k, v] of Object.entries(saved))
    if (v === undefined) Reflect.deleteProperty(process.env, k);
    else process.env[k] = v;
  process.exitCode = undefined;
});

describe('aws forward renders placeholders (#105)', () => {
  it('renders env from the dotenv values, as argv passed verbatim', async () => {
    await run(['aws', 's3', 'ls', "'s3://{{env.BUCKET}}'"], 'BUCKET=my"b\n');
    expect(forwards).toEqual([
      expect.objectContaining({
        argv: ['aws', 's3', 'ls', 's3://my"b'],
        verbatim: true,
      }),
    ]);
  });

  it('renders dotenv values that reach only the overlay', async () => {
    // -P: the dotenv values are not loaded into process.env.
    await run(['-P', 'aws', 'x', '{{env.BUCKET}}'], 'BUCKET=only-dotenv\n');
    expect(forwards[0]?.argv).toEqual(['aws', 'x', 'only-dotenv']);
  });

  it('renders the pre-session secret; the child gets the session credentials', async () => {
    await run(
      ['aws', 'x', '{{env.AWS_SECRET_ACCESS_KEY}}'],
      'AWS_PROFILE=p\nAWS_ACCESS_KEY_ID=dotenv-id\nAWS_SECRET_ACCESS_KEY=dotenv-secret\n',
    );
    expect(forwards[0]?.argv).toEqual(['aws', 'x', 'dotenv-secret']);
    expect(forwards[0]?.env.AWS_SECRET_ACCESS_KEY).toBe('exported-secret');
  });

  it('renders an ambient pre-session secret, not the session one', async () => {
    process.env.AWS_SECRET_ACCESS_KEY = 'ambient-secret'; // restored by afterEach
    await run(['aws', 'x', '{{env.AWS_SECRET_ACCESS_KEY}}'], 'AWS_PROFILE=p\n');
    expect(forwards[0]?.argv).toEqual(['aws', 'x', 'ambient-secret']);
    expect(forwards[0]?.env.AWS_SECRET_ACCESS_KEY).toBe('exported-secret');
  });

  it('fails, naming the placeholder, when there was no pre-session value', async () => {
    const r = await run(
      ['aws', 'x', '{{env.AWS_SECRET_ACCESS_KEY}}'],
      'AWS_PROFILE=p\n',
    );
    expect(forwards).toHaveLength(0);
    const output = r.output.join('\n');
    expect(output).toContain('cannot render {{env.AWS_SECRET_ACCESS_KEY}}');
    expect(output).not.toContain('exported-secret');
    expect(exitCodes).toEqual([1]);
  });

  it("the plugin's own AWS CLI calls are not rendered", async () => {
    probeAnswers = {};
    await run(
      ['aws', '--profile', '{{env.P}}', 'sts', 'get-caller-identity'],
      'P=x\n',
    );
    expect(probes.flat()).toContain('{{env.P}}');
    expect(probes.flat()).not.toContain('x');
  });
});

describe('preSessionEnv', () => {
  it('returns a copy of env when the invocation has no session', async () => {
    const { preSessionEnv } = await import('./session');
    const env = { A: '1' };
    const out = preSessionEnv({ dotenv: {} } as never, env);
    expect(out).toEqual(env);
    expect(out).not.toBe(env);
  });
});

describe('aws forward shell (D73)', () => {
  it("an aws script's shell: true follows the root shell", async () => {
    await runFixtureCli(
      ['--shell', '/bin/sh', 'aws', 'x'],
      {
        'getdotenv.config.json': JSON.stringify({
          scripts: { aws: { cmd: 'aws', shell: true } },
        }),
      },
      { compose: (p) => p.use(awsPlugin()) },
    );
    expect(forwards[0]?.shell).toBe('/bin/sh');
  });
});
