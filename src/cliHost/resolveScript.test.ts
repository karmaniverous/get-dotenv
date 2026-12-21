/**
 * #103: script lookup with arguments (Decisions 52, 58, 61). The whole input
 * first, then the first word of a script that declares params; exact count.
 */
import { describe, expect, it } from 'vitest';

import { resolveCommand, resolveShell } from './resolve';
import { resolveScript, ScriptUsageError } from './resolveScript';
import type { ScriptsTable } from './types';

const deploy = {
  cmd: 'git push -f origin HEAD:refs/heads/preview/{{params.target}}',
  params: ['target'],
};
const tag = {
  cmd: 'git tag {{params.name}} {{params.ref}}',
  params: ['name', 'ref'],
};
// `resolveScript` takes any table. 'git status' can only come from code: a
// config's scripts table refuses a spaced name (Decision 69).
const scripts: ScriptsTable = {
  hello: 'echo hello',
  tsc: { cmd: 'tsc -p .', shell: false },
  'git status': 'git status --short',
  'deploy-preview': deploy,
  tag,
  none: { cmd: 'echo none', params: [] },
};

const usage = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof ScriptUsageError) return err;
    throw err;
  }
  throw new Error('expected a ScriptUsageError');
};

describe('resolveScript', () => {
  it.each([
    ['hello', 'echo hello'],
    [['hello'], 'echo hello'],
    ['git status', 'git status --short'],
    [['git', 'status'], 'git status --short'],
    ['none', { cmd: 'echo none', params: [] }],
  ] as const)('%j resolves by whole input with no params', (input, script) => {
    expect(resolveScript(scripts, input)).toEqual({ script, params: {} });
  });

  it.each([
    ['tsc --noEmit'],
    [['tsc', '--noEmit']],
    ['hello world'],
    ['none x'],
    ['echo {{env.X}}'],
    [['deploy-preview bali']],
    [''],
    [[]],
    ['toString x'],
    [['constructor', 'x']],
  ] as const)(
    '%j is a typed command (no first-word match without params)',
    (input) => {
      expect(resolveScript(scripts, input)).toEqual({ command: input });
    },
  );

  it.each([
    [['deploy-preview', 'bali'], { target: 'bali' }],
    ['deploy-preview bali', { target: 'bali' }],
    [['deploy-preview', 'a b'], { target: 'a b' }],
    ["deploy-preview 'a b'", { target: 'a b' }],
    [['deploy-preview', ''], { target: '' }],
  ] as const)('%j binds the first word with its params', (input, params) => {
    expect(resolveScript(scripts, input)).toEqual({ script: deploy, params });
  });

  it('binds several params in order', () => {
    expect(resolveScript(scripts, ['tag', 'v1', 'HEAD~1'])).toEqual({
      script: tag,
      params: { name: 'v1', ref: 'HEAD~1' },
    });
  });

  it.each([
    [['deploy-preview'], 0],
    ['deploy-preview', 0],
    [['deploy-preview', 'bali', 'extra'], 2],
    ['deploy-preview bali extra', 2],
  ] as const)('%j is a usage error naming the usage', (input, given) => {
    const err = usage(() => resolveScript(scripts, input));
    expect(err.script).toBe('deploy-preview');
    expect(err.usage).toBe('deploy-preview <target>');
    expect(err.message).toBe(
      `script "deploy-preview" takes 1 argument, got ${String(given)}. Usage: deploy-preview <target>`,
    );
  });

  it('never puts an argument in the message', () => {
    const err = usage(() => resolveScript(scripts, ['tag', 'secret-value']));
    expect(err.message).not.toContain('secret-value');
    expect(err.message).toContain('takes 2 arguments, got 1');
    expect(err.usage).toBe('tag <name> <ref>');
    expect(err.name).toBe('ScriptUsageError');
  });

  it('the whole input wins over a first-word match', () => {
    // A table from code: a config refuses the spaced name (Decision 69).
    const table: ScriptsTable = {
      deploy: { cmd: 'deploy {{params.t}}', params: ['t'] },
      'deploy prod': 'deploy --prod',
    };
    expect(resolveScript(table, ['deploy', 'prod'])).toEqual({
      script: 'deploy --prod',
      params: {},
    });
    expect(resolveScript(table, ['deploy', 'dev'])).toEqual({
      script: table.deploy,
      params: { t: 'dev' },
    });
  });

  it('only own keys are scripts, for the first word too', () => {
    const inherited = Object.create({ deploy }) as ScriptsTable;
    expect(resolveScript(inherited, ['deploy', 'bali'])).toEqual({
      command: ['deploy', 'bali'],
    });
  });

  it('with no table, everything is a typed command', () => {
    expect(resolveScript(undefined, 'deploy-preview bali')).toEqual({
      command: 'deploy-preview bali',
    });
  });

  it('leaves resolveCommand and resolveShell as they were (whole input only)', () => {
    expect(resolveCommand(scripts, 'deploy-preview bali')).toBe(
      'deploy-preview bali',
    );
    expect(resolveCommand(scripts, 'deploy-preview')).toBe(deploy.cmd);
    expect(resolveShell(scripts, 'tsc', true)).toBe(false);
    expect(resolveShell(scripts, 'tsc --noEmit', true)).toBe(true);
  });
});
