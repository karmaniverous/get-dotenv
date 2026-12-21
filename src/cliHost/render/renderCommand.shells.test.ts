/**
 * #104: a rendered value reaches the child as one literal argument through
 * each real shell (Decision 59), outside quotes, inside `'…'`, inside `"…"`
 * and spliced into a word, and a placeholder can name the command.
 */
import { spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { HOSTILE, printArgvAscii } from '@/test/support/shellArgs';

import { runCommandResult } from '../exec';
import { joinForShell, shellKind } from '../shell';
import { RenderError } from './placeholders';
import { renderCommand } from './renderCommand';

// pwsh is optional on a developer machine; both CI legs have it.
const hasPwsh =
  spawnSync('pwsh', ['-NoProfile', '-Command', 'exit 0']).status === 0;
const shells = [
  ...(process.platform === 'win32'
    ? ['powershell.exe', 'cmd.exe']
    : ['/bin/bash', '/bin/sh']),
  ...(hasPwsh ? ['pwsh'] : []),
];

type Context =
  'bare' | 'single' | 'double' | 'spliced' | 'curly single' | 'curly double';
const template: Record<Context, string> = {
  bare: '{{params.v}}',
  single: "'{{params.v}}'",
  double: '"{{params.v}}"',
  spliced: 'pre{{params.v}}post',
  // PowerShell takes curly quotes as its own quote characters.
  'curly single': '\u2018{{params.v}}\u2019',
  'curly double': '\u201C{{params.v}}\u201D',
};
const expected = (context: Context, v: string) =>
  context === 'spliced' ? `pre${v}post` : v;

/**
 * Where a shell can't carry a value, the renderer must refuse it (a
 * RenderError), never pass something else. These are the refusals the
 * design lists; anything else must arrive intact.
 */
const refused = (shell: string, context: Context, v: string): boolean => {
  const kind = shellKind(shell);
  const quoted = context === 'double';
  if (kind === 'cmd') {
    if (context === 'single') return false;
    if (quoted) return /["%\r\n]/.test(v);
    return /[\r\n]/.test(v);
  }
  const inQuotes = context !== 'bare' && context !== 'spliced';
  // Windows PowerShell rebuilds the word, so --% goes in as @('--%').
  if (kind === 'pwsh' && inQuotes && v === '--%') return true;
  return false;
};

const contexts = (shell: string): Context[] => {
  const kind = shellKind(shell);
  if (kind === 'cmd') return ['bare', 'double', 'spliced'];
  const posix: Context[] = ['bare', 'single', 'double', 'spliced'];
  return kind === 'posix' ? posix : [...posix, 'curly single', 'curly double'];
};

const echo = async (shell: string, rendered: string) => {
  const { stdout, stderr, exitCode } = await runCommandResult(rendered, shell);
  expect({ stderr, exitCode }).toEqual({ stderr: '', exitCode: 0 });
  return JSON.parse(stdout) as string[];
};

describe.each(shells)('renderCommand through %s (#104)', (shell) => {
  const prefix = joinForShell(printArgvAscii, shell);

  it.each(contexts(shell))(
    'every hostile value arrives intact %s',
    async (context) => {
      const values = HOSTILE.filter((v) => !refused(shell, context, v));
      const command = [prefix, ...values.map(() => template[context])]
        .join(' ')
        // One placeholder per value: params.v0, params.v1, …
        .replace(
          /\{\{params\.v\}\}/g,
          (() => {
            let n = 0;
            return () => `{{params.v${String(n++)}}}`;
          })(),
        );
      const params = Object.fromEntries(
        values.map((v, i) => [`v${String(i)}`, v]),
      );
      const rendered = renderCommand(command, { env: {}, params }, shell);
      expect(typeof rendered).toBe('string');
      expect(await echo(shell, rendered as string)).toEqual(
        values.map((v) => expected(context, v)),
      );
    },
  );

  it.each(contexts(shell))('refuses what it cannot carry %s', (context) => {
    for (const v of HOSTILE.filter((h) => refused(shell, context, h)))
      expect(() =>
        renderCommand(
          `${prefix} ${template[context]}`,
          { env: {}, params: { v } },
          shell,
        ),
      ).toThrow(RenderError);
  });

  it('joins a value with the text around it', async () => {
    const data = { env: {}, pkg: { version: '8.3.0' } };
    const command = `${prefix} m "Release {{pkg.version}}" {{pkg.version}}-rc release/{{pkg.version}}`;
    expect(
      await echo(shell, renderCommand(command, data, shell) as string),
    ).toEqual(['m', 'Release 8.3.0', '8.3.0-rc', 'release/8.3.0']);
  });

  it('runs a placeholder in command position', async () => {
    const [, ...rest] = printArgvAscii;
    const command = `{{params.tool}} ${joinForShell(['x', ...rest], shell).slice(2)} a`;
    const rendered = renderCommand(
      command,
      { env: {}, params: { tool: process.execPath } },
      shell,
    );
    expect(await echo(shell, rendered as string)).toEqual(['a']);
  });
});
