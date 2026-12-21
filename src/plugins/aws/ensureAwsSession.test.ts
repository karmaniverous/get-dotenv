/**
 * #102: `ensureAwsSession` gives a plugin mounted beside `aws` the
 * invocation's AWS session. The AWS CLI is stubbed: nothing reaches AWS.
 */
import { Command } from '@commander-js/extra-typings';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { GetDotenvCli } from '@/src/cliHost';
import { definePlugin } from '@/src/cliHost/definePlugin';

import { runFixtureCli } from '../../../test/support/fixtureCli';
import { awsPlugin, ensureAwsSession } from '.';
import { registerAwsPlugin } from './ensureAwsSession';
import type { AwsPluginConfig } from './types';

type Env = Record<string, string | undefined>;

/** Stubbed AWS CLI probes: argv → stdout (exit 0), else exit 1. */
let probeAnswers: Record<string, string> = {};
const probes: string[][] = [];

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
  };
});

/** What the `sibling` action saw. */
let seen:
  | {
      session: Awaited<ReturnType<typeof ensureAwsSession>>;
      env: Env;
      aws: unknown;
    }
  | undefined;

/** A plugin whose action calls ensureAwsSession (with `overrides`). */
const sibling = (ns: string, overrides?: Partial<AwsPluginConfig>) =>
  definePlugin({
    ns,
    setup(cli) {
      cli.action(async () => {
        const session = await ensureAwsSession(cli, { overrides });
        seen = {
          session,
          env: {
            AWS_PROFILE: process.env.AWS_PROFILE,
            AWS_REGION: process.env.AWS_REGION,
            AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
          },
          aws: cli.getCtx().plugins?.aws,
        };
      });
      return undefined;
    },
  });

/** What the last `sibling` action saw (a call, so TS does not narrow it). */
const saw = () => seen;

const run = (
  args: string[],
  files: Record<string, string>,
  compose: (p: GetDotenvCli) => GetDotenvCli,
) => runFixtureCli(args, files, { compose });

const exportCalls = () =>
  probes.filter(
    (p) => p.includes('export-credentials') && p.includes('process'),
  );

const CREDS = JSON.stringify({
  AccessKeyId: 'exported-id',
  SecretAccessKey: 'exported-secret',
});

describe('ensureAwsSession (#102)', () => {
  beforeEach(() => {
    probeAnswers = {};
    probes.length = 0;
    seen = undefined;
  });

  it('returns undefined when the host mounts no aws plugin', async () => {
    // An earlier host in this process mounted aws; this one does not.
    await run(['sib'], { '.env': 'AWS_LOCAL_PROFILE=p\n' }, (p) =>
      p.use(awsPlugin()).use(sibling('sib')),
    );
    seen = undefined;
    probes.length = 0;
    const r = await run(['sib'], { '.env': 'AWS_LOCAL_PROFILE=p\n' }, (p) =>
      p.use(sibling('sib')),
    );
    expect(r.error).toBeUndefined();
    expect(saw()?.session).toBeUndefined();
    expect(probes).toEqual([]);
  });

  it('from a sibling action: resolves the session and applies it to process.env and ctx', async () => {
    probeAnswers[
      'aws configure export-credentials --profile dev --format process'
    ] = CREDS;
    await run(
      ['sib'],
      { '.env': 'AWS_LOCAL_PROFILE=dev\nAWS_REGION=eu-west-1\n' },
      (p) => p.use(awsPlugin()).use(sibling('sib')),
    );
    expect(saw()?.session).toEqual({
      context: {
        profile: 'dev',
        region: 'eu-west-1',
        credentials: {
          accessKeyId: 'exported-id',
          secretAccessKey: 'exported-secret',
        },
      },
      env: {
        AWS_PROFILE: undefined,
        AWS_DEFAULT_PROFILE: undefined,
        AWS_SDK_LOAD_CONFIG: undefined,
        AWS_ACCESS_KEY_ID: 'exported-id',
        AWS_SECRET_ACCESS_KEY: 'exported-secret',
        AWS_SESSION_TOKEN: undefined,
        AWS_REGION: 'eu-west-1',
        AWS_DEFAULT_REGION: 'eu-west-1',
      },
    });
    expect(saw()?.env).toEqual({
      AWS_PROFILE: undefined,
      AWS_REGION: 'eu-west-1',
      AWS_ACCESS_KEY_ID: 'exported-id',
    });
    expect(saw()?.aws).toEqual({ profile: 'dev', region: 'eu-west-1' });
  });

  it('with aws on the invoked command path: one set of probes', async () => {
    await run(['aws', 'sib'], { '.env': 'AWS_LOCAL_PROFILE=dev\n' }, (p) =>
      p.use(awsPlugin().use(sibling('sib'))),
    );
    expect(saw()?.session?.context.profile).toBe('dev');
    expect(exportCalls()).toHaveLength(1);
  });

  it('with aws on the path, the aws flags win and overrides do not re-resolve', async () => {
    await run(
      ['aws', '--profile', 'flag', 'sib'],
      { '.env': 'AWS_LOCAL_PROFILE=dev\n' },
      (p) => p.use(awsPlugin().use(sibling('sib', { profile: 'ovr' }))),
    );
    expect(saw()?.session?.context.profile).toBe('flag');
    expect(probes.flat()).not.toContain('ovr');
  });

  it('works when aws is mounted under another name', async () => {
    await run(['sib'], { '.env': 'AWS_LOCAL_PROFILE=dev\n' }, (p) =>
      p.use(awsPlugin(), { ns: 'cloud' }).use(sibling('sib')),
    );
    expect(saw()?.session?.context.profile).toBe('dev');
    expect(saw()?.env.AWS_PROFILE).toBe('dev');
  });

  it('overrides beat the plugins.aws config', async () => {
    const files = {
      '.env': 'AWS_LOCAL_PROFILE=dotenv\n',
      'getdotenv.config.json': JSON.stringify({
        plugins: { aws: { profile: 'cfg', region: 'us-east-2' } },
      }),
    };
    await run(['sib'], files, (p) =>
      p.use(awsPlugin()).use(sibling('sib', { profile: 'ovr' })),
    );
    expect(saw()?.session?.context).toMatchObject({
      profile: 'ovr',
      region: 'us-east-2',
    });
    expect(probes.flat()).not.toContain('cfg');

    // Without overrides, the config applies.
    seen = undefined;
    await run(['sib'], files, (p) => p.use(awsPlugin()).use(sibling('sib')));
    expect(saw()?.session?.context.profile).toBe('cfg');
  });

  it("strategy 'none': resolves only the region, no credential probes", async () => {
    await run(
      ['sib'],
      { '.env': 'AWS_LOCAL_PROFILE=dev\nAWS_REGION=ap-south-1\n' },
      (p) => p.use(awsPlugin()).use(sibling('sib', { strategy: 'none' })),
    );
    expect(saw()?.session?.context).toEqual({
      profile: 'dev',
      region: 'ap-south-1',
    });
    expect(exportCalls()).toEqual([]);
  });

  it('a preSubcommand hook gets undefined while a child renders help (#84)', async () => {
    let hookSaw: unknown = 'not called';
    const parent = () =>
      definePlugin({
        ns: 'dev',
        setup(cli) {
          cli.hook('preSubcommand', async () => {
            hookSaw = await ensureAwsSession(cli);
          });
          cli.ns('child').action(() => undefined);
          return undefined;
        },
      });
    await run(
      ['dev', 'child', '-h'],
      { '.env': 'AWS_LOCAL_PROFILE=dev\n' },
      (p) => p.use(awsPlugin()).use(parent()),
    );
    expect(hookSaw).toBeUndefined();
    expect(probes).toEqual([]);

    // Without -h the same hook gets the session.
    await run(['dev', 'child'], { '.env': 'AWS_LOCAL_PROFILE=dev\n' }, (p) =>
      p.use(awsPlugin()).use(parent()),
    );
    expect(hookSaw).toMatchObject({ context: { profile: 'dev' } });
  });

  it('takes thisCommand, works with aws nested under another plugin, and resolves once across calls', async () => {
    let calls: unknown[] = [];
    const wrapper = () => definePlugin({ ns: 'tools', setup: () => undefined });
    const twice = () =>
      definePlugin({
        ns: 'sib',
        setup(cli) {
          cli.action(async (_opts, thisCommand) => {
            calls = [
              await ensureAwsSession(thisCommand),
              await ensureAwsSession(thisCommand, {
                overrides: { profile: 'ignored' },
              }),
            ];
          });
          return undefined;
        },
      });
    await run(['sib'], { '.env': 'AWS_LOCAL_PROFILE=dev\n' }, (p) =>
      p.use(wrapper().use(awsPlugin())).use(twice()),
    );
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ context: { profile: 'dev' } });
    expect(calls[1]).toEqual(calls[0]);
    expect(exportCalls()).toHaveLength(1);
    expect(probes.flat()).not.toContain('ignored');
  });

  it('throws a clear error when the aws plugin is mounted under a non-host root', async () => {
    const root = new Command('plain');
    const mount = root.command('aws');
    registerAwsPlugin(mount as never, awsPlugin());
    await expect(ensureAwsSession(mount)).rejects.toThrow(
      /not a GetDotenvCli host/,
    );
  });

  it('refresh: resolves again, applies and keeps the new session', async () => {
    let calls: unknown[] = [];
    let envAfter: string | undefined;
    const refresher = () =>
      definePlugin({
        ns: 'sib',
        setup(cli) {
          cli.action(async () => {
            const first = await ensureAwsSession(cli);
            probeAnswers[
              'aws configure export-credentials --profile dev --format process'
            ] = JSON.stringify({
              AccessKeyId: 'renewed-id',
              SecretAccessKey: 'renewed-secret',
            });
            const cached = await ensureAwsSession(cli);
            const renewed = await ensureAwsSession(cli, {
              refresh: true,
            });
            const after = await ensureAwsSession(cli);
            envAfter = process.env.AWS_ACCESS_KEY_ID;
            calls = [first, cached, renewed, after];
          });
          return undefined;
        },
      });
    probeAnswers[
      'aws configure export-credentials --profile dev --format process'
    ] = CREDS;
    await run(['sib'], { '.env': 'AWS_LOCAL_PROFILE=dev\n' }, (p) =>
      p.use(awsPlugin()).use(refresher()),
    );
    const ids = calls.map(
      (c) =>
        (c as { context: { credentials?: { accessKeyId: string } } }).context
          .credentials?.accessKeyId,
    );
    expect(ids).toEqual([
      'exported-id',
      'exported-id',
      'renewed-id',
      'renewed-id',
    ]);
    expect(envAfter).toBe('renewed-id');
    expect(exportCalls()).toHaveLength(2);
  });

  it("refresh from an aws child keeps the invocation's aws flags", async () => {
    let renewed: Awaited<ReturnType<typeof ensureAwsSession>>;
    const child = () =>
      definePlugin({
        ns: 'sib',
        setup(cli) {
          cli.action(async () => {
            renewed = await ensureAwsSession(cli, {
              refresh: true,
            });
          });
          return undefined;
        },
      });
    probeAnswers[
      'aws configure export-credentials --profile flagged --format process'
    ] = CREDS;
    await run(
      ['aws', '--profile', 'flagged', 'sib'],
      {
        'getdotenv.config.json': JSON.stringify({
          plugins: { aws: { profile: 'cfg' } },
        }),
      },
      (p) => p.use(awsPlugin().use(child())),
    );
    expect(renewed?.context.profile).toBe('flagged');
    const profiles = exportCalls().map((p) => p[p.indexOf('--profile') + 1]);
    expect(profiles).toEqual(['flagged', 'flagged']);
  });

  it('refresh with overrides: the overrides apply to the new session and stick', async () => {
    let renewed: Awaited<ReturnType<typeof ensureAwsSession>>;
    let later: Awaited<ReturnType<typeof ensureAwsSession>>;
    let regionAfter: string | undefined;
    const refresher = () =>
      definePlugin({
        ns: 'sib',
        setup(cli) {
          cli.action(async () => {
            await ensureAwsSession(cli);
            renewed = await ensureAwsSession(cli, {
              refresh: true,
              overrides: { region: 'r2' },
            });
            regionAfter = process.env.AWS_REGION;
            later = await ensureAwsSession(cli);
          });
          return undefined;
        },
      });
    await run(
      ['sib'],
      { '.env': 'AWS_LOCAL_PROFILE=dev\nAWS_REGION=r1\n' },
      (p) => p.use(awsPlugin()).use(refresher()),
    );
    expect(renewed?.context.region).toBe('r2');
    expect(regionAfter).toBe('r2');
    expect(later?.context.region).toBe('r2');
  });

  it("prefer 'profile': a profile-mode env; process.env keeps the session", async () => {
    probeAnswers[
      'aws configure export-credentials --profile dev --format process'
    ] = CREDS;
    let got: unknown;
    let keyInProcess: string | undefined;
    const preferring = () =>
      definePlugin({
        ns: 'sib',
        setup(cli) {
          cli.action(async () => {
            got = await ensureAwsSession(cli, { prefer: 'profile' });
            keyInProcess = process.env.AWS_ACCESS_KEY_ID;
          });
          return undefined;
        },
      });
    await run(
      ['sib'],
      { '.env': 'AWS_LOCAL_PROFILE=dev\nAWS_REGION=eu-west-1\n' },
      (p) => p.use(awsPlugin()).use(preferring()),
    );
    expect(got).toMatchObject({
      context: { profile: 'dev', credentials: { accessKeyId: 'exported-id' } },
    });
    expect((got as { env: unknown }).env).toEqual({
      AWS_ACCESS_KEY_ID: undefined,
      AWS_SECRET_ACCESS_KEY: undefined,
      AWS_SESSION_TOKEN: undefined,
      AWS_PROFILE: 'dev',
      AWS_DEFAULT_PROFILE: 'dev',
      AWS_SDK_LOAD_CONFIG: '1',
      AWS_REGION: 'eu-west-1',
      AWS_DEFAULT_REGION: 'eu-west-1',
    });
    expect(keyInProcess).toBe('exported-id');
  });

  it("prefer 'profile' without a profile: the credentials env", async () => {
    let got: unknown;
    const preferring = () =>
      definePlugin({
        ns: 'sib',
        setup(cli) {
          cli.action(async () => {
            got = await ensureAwsSession(cli, { prefer: 'profile' });
          });
          return undefined;
        },
      });
    await run(
      ['sib'],
      {
        '.env':
          'AWS_ACCESS_KEY_ID=static-id\nAWS_SECRET_ACCESS_KEY=static-secret\n',
      },
      (p) => p.use(awsPlugin()).use(preferring()),
    );
    expect((got as { env: Record<string, unknown> }).env).toMatchObject({
      AWS_ACCESS_KEY_ID: 'static-id',
      AWS_PROFILE: undefined,
    });
  });

  it('is exported from the plugins barrel and the aws subpath', async () => {
    const barrel = await import('../index');
    const aws = await import('.');
    expect(barrel.ensureAwsSession).toBe(ensureAwsSession);
    expect(barrel.awsSessionEnv).toBe(aws.awsSessionEnv);
    expect(Object.keys(aws).sort()).toEqual([
      'awsPlugin',
      'awsSessionEnv',
      'ensureAwsSession',
      'getAwsRegion',
    ]);
  });

  it('does not run for a help invocation', async () => {
    await run(['sib', '-h'], { '.env': 'AWS_LOCAL_PROFILE=dev\n' }, (p) =>
      p.use(awsPlugin()).use(sibling('sib')),
    );
    expect(saw()).toBeUndefined();
    expect(probes).toEqual([]);
  });
});
