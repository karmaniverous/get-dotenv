/**
 * #104: placeholder grammar, values, errors and the argv / string forms of
 * `renderCommand` (Decisions 54, 59, 63, 64, 65).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RenderError } from './placeholders';
import { renderCommand } from './renderCommand';

const data = {
  pkg: {
    version: '8.3.0',
    private: true,
    port: 8080,
    scripts: { 'build:watch': 'tsc -w' },
    files: ['dist'],
    repository: { type: 'git' },
    nothing: null,
    empty: '',
  },
  env: { API_URL: 'https://x', SECRET: 's3cr3t value' },
  params: { target: 'bali', blank: '' },
};
const argv = (command: string) => renderCommand([command], data, false)[0];

const renderError = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof RenderError) return err;
    throw err;
  }
  throw new Error('expected a RenderError');
};

describe('placeholder grammar', () => {
  it.each([
    ['{{pkg.version}}', '8.3.0'],
    ['{{ pkg.version }}', '8.3.0'],
    ['{{\tpkg.version  }}', '8.3.0'],
    ['{{env.API_URL}}', 'https://x'],
    ['{{params.target}}', 'bali'],
    ['{{pkg.scripts.build:watch}}', 'tsc -w'],
    ['{{pkg.files.0}}', 'dist'],
    ['v{{pkg.version}}-{{params.target}}', 'v8.3.0-bali'],
  ])('%s renders', (command, out) => {
    expect(argv(command)).toBe(out);
  });

  it.each([
    "'{{.State.Status}}'",
    '{{range .}}{{.title}}{{end}}',
    '{{json .}}',
    '{{pkg}}',
    '{{env}}',
    '{{params}}',
    '{{pkg.}}',
    '{{pkg..version}}',
    '{{other.version}}',
    '{{ pkg . version }}',
    '{pkg.version}',
    '{{{pkg}}}',
    '\\{{json .}}',
  ])('%s passes through as written', (command) => {
    expect(argv(command)).toBe(command);
  });

  it('\\{{ before a placeholder gives it literally, without the backslash', () => {
    expect(argv('\\{{pkg.version}}/{{pkg.version}}')).toBe(
      '{{pkg.version}}/8.3.0',
    );
    expect(renderCommand('echo \\{{env.X}}', data, '/bin/bash')).toBe(
      'echo {{env.X}}',
    );
    expect(renderCommand("echo '\\{{env.X}}'", data, 'pwsh')).toBe(
      "echo '{{env.X}}'",
    );
    expect(renderCommand('echo \\{{env.X}}', data, 'cmd.exe')).toBe(
      'echo {{env.X}}',
    );
  });
});

describe('values', () => {
  it.each([
    ['{{pkg.private}}', 'true'],
    ['{{pkg.port}}', '8080'],
    ['{{pkg.empty}}', ''],
  ])('%s renders %j', (command, out) => {
    expect(argv(command)).toBe(out);
  });

  it.each([
    ['{{pkg.verison}}', 'it has no value'],
    ['{{env.UNSET}}', 'it has no value'],
    ['{{params.x}}', 'it has no value'],
    ['{{pkg.version.major}}', 'it has no value'],
    ['{{pkg.toString}}', 'it has no value'],
    ['{{pkg.nothing}}', 'its value is not a string, number or boolean'],
    ['{{pkg.files}}', 'its value is not a string, number or boolean'],
    ['{{pkg.repository}}', 'its value is not a string, number or boolean'],
  ])('%s is a render error: %s', (command, reason) => {
    const err = renderError(() => argv(`run ${command}`));
    expect(err.placeholder).toBe(command);
    expect(err.message).toBe(
      `cannot render ${command} in command "run ${command}": ${reason}`,
    );
  });

  it('a pkg placeholder with no package.json is a render error', () => {
    expect(
      renderError(() =>
        renderCommand(
          ['{{pkg.version}}'],
          { env: {}, pkg: () => undefined },
          false,
        ),
      ).message,
    ).toContain('there is no package.json');
  });

  it('never puts a value in an error', () => {
    const err = renderError(() =>
      renderCommand(
        'echo {{env.SECRET}} $(x {{params.nope}})',
        data,
        '/bin/bash',
      ),
    );
    expect(err.message).not.toContain('s3cr3t');
  });

  it('reads pkg only when used, and once', () => {
    const pkg = vi.fn(() => ({ version: '1.0.0' }));
    renderCommand(['echo', '{{env.API_URL}}'], { env: data.env, pkg }, false);
    expect(pkg).not.toHaveBeenCalled();
    expect(
      renderCommand(
        ['{{pkg.version}}', '{{pkg.version}}'],
        { env: {}, pkg },
        false,
      ),
    ).toEqual(['1.0.0', '1.0.0']);
    expect(pkg).toHaveBeenCalledTimes(1);
  });

  it('params default to none', () => {
    expect(() => renderCommand(['{{params.x}}'], { env: {} }, false)).toThrow(
      RenderError,
    );
  });
});

describe('env keys on Windows', () => {
  const platform = process.platform;
  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: platform });
  });

  const render = () =>
    renderCommand(['{{env.path}}'], { env: { Path: 'C:\\Windows' } }, false);

  it('on win32, {{env.path}} finds Path', () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    expect(render()).toEqual(['C:\\Windows']);
  });

  it('elsewhere, {{env.path}} does not find Path', () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    expect(render).toThrow(RenderError);
  });

  it('on win32, a key no case matches has no value', () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    expect(() =>
      renderCommand(['{{env.nope}}'], { env: { Path: 'x' } }, false),
    ).toThrow(RenderError);
  });

  it('an exact key wins on Windows', () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    expect(
      renderCommand(['{{env.Path}}'], { env: { PATH: 'a', Path: 'b' } }, false),
    ).toEqual(['b']);
  });
});

describe('argv and string forms', () => {
  it('argv: each value goes into its token as is, under any shell', () => {
    for (const shell of [false, true, '/bin/bash', 'pwsh', 'cmd.exe'])
      expect(
        renderCommand(
          ['echo', '{{env.SECRET}}', 'x{{params.blank}}'],
          data,
          shell,
        ),
      ).toEqual(['echo', 's3cr3t value', 'x']);
  });

  it('a string with the shell off is tokenized, then each token rendered', () => {
    expect(
      renderCommand(
        "node -e 'console.log(1)' {{env.SECRET}} {{params.blank}} '{{params.target}} x'",
        data,
        false,
      ),
    ).toEqual(['node', '-e', 'console.log(1)', 's3cr3t value', '', 'bali x']);
  });

  it('shell: true is the OS default shell', () => {
    const expected =
      process.platform === 'win32' ? `'"s3cr3t value"'` : "'s3cr3t value'";
    expect(renderCommand('echo {{env.SECRET}}', data, true)).toBe(
      `echo ${expected}`,
    );
  });
});

describe('string insertion per shell', () => {
  const v = { env: {}, params: { v: `it's "q" $x`, tool: 'node', e: '' } };

  it.each([
    ['/bin/bash', 'echo {{params.v}}', `echo 'it'\\''s "q" $x'`],
    ['/bin/bash', "echo '{{params.v}}'", `echo 'it'\\''s "q" $x'`],
    ['/bin/bash', 'echo "{{params.v}}"', 'echo "it\'s \\"q\\" \\$x"'],
    ['/bin/bash', 'echo \\"{{params.tool}}', 'echo \\"node'],
    ['/bin/bash', 'echo {{params.e}}', "echo ''"],
    ['/bin/bash', 'echo \\"{{params.v}}', `echo \\"'it'\\''s "q" $x'`],
    ['/bin/bash', `echo "\\"{{params.v}}"`, `echo "\\"it's \\"q\\" \\$x"`],
    ['pwsh', 'echo {{params.v}}', `echo 'it''s "q" $x'`],
    ['pwsh', 'echo pre{{params.tool}}post', "echo 'prenodepost'"],
    ['pwsh', "echo '{{params.v}}'", `echo 'it''s "q" $x'`],
    ['pwsh', 'echo "{{params.v}}"', 'echo "it\'s `"q`" `$x"'],
    ['pwsh', 'echo "a""{{params.tool}}"', 'echo "a""node"'],
    ['pwsh', "echo 'a''{{params.tool}}'", "echo 'a''node'"],
    ['pwsh', 'echo "`"{{params.tool}}"', 'echo "`"node"'],
    ['pwsh', '{{params.tool}} -v', "& 'node' -v"],
    ['pwsh', 'a; {{params.tool}} | {{params.tool}}', "a; & 'node' | & 'node'"],
    [
      'pwsh',
      'a && {{params.tool}} || ({{params.tool}})',
      "a && & 'node' || (& 'node')",
    ],
    ['pwsh', '& {{params.tool}}', "& 'node'"],
    ['pwsh', 'echo {{params.e}}', "echo ''"],
    ['powershell.exe', 'echo {{params.e}}', `echo '""'`],
    ['powershell.exe', 'echo {{params.v}}', `echo '"it''s ""q"" $x"'`],
    ['powershell.exe', 'echo "{{params.v}}"', `echo '"it''s ""q"" $x"'`],
    [
      'powershell.exe',
      'echo a\'b {{params.tool}}\'"c""d"',
      `echo '"ab nodec""d"'`,
    ],
    ['powershell.exe', 'echo "{{params.e}}"', `echo '""'`],
    ['powershell.exe', '"{{params.tool}}" -v', "& 'node' -v"],
    ['cmd.exe', '{{params.tool}} -v', 'node -v'],
    ['cmd.exe', 'a & {{params.tool}}', 'a & node'],
    ['cmd.exe', 'echo {{params.tool}}', 'echo ^"node^"'],
    ['cmd.exe', 'echo "a {{params.tool}}"', 'echo "a node"'],
    ['cmd.exe', "echo '{{params.tool}}'", 'echo \'^"node^"\''],
    ['cmd.exe', 'echo ^"{{params.tool}}', 'echo ^"^"node^"'],
  ])('%s: %s', (shell, command, out) => {
    expect(renderCommand(command, v, shell)).toBe(out);
  });

  it('cmd.exe doubles a value’s trailing backslashes before a closing quote', () => {
    const d = { env: {}, params: { p: 'C:\\dir\\' } };
    expect(renderCommand('x "{{params.p}}"', d, 'cmd.exe')).toBe(
      'x "C:\\dir\\\\"',
    );
    expect(renderCommand('x "{{params.p}} y"', d, 'cmd.exe')).toBe(
      'x "C:\\dir\\ y"',
    );
  });

  it.each([
    ['pwsh', 'echo $a{{params.tool}}', 'quote the word that holds it'],
    ['pwsh', "echo {{params.tool}}'x'", 'quote the word that holds it'],
    ['pwsh', 'echo `a{{params.tool}}', 'quote the word that holds it'],
    ['pwsh', 'echo "{{params.dd}}"', '--% as its stop-parsing marker'],
    ['powershell.exe', 'echo "$HOME {{params.tool}}"', 'must not use $'],
    ['powershell.exe', "echo $a'{{params.tool}}'", 'must not use $'],
    ['powershell.exe', 'echo "`n{{params.tool}}"', 'must not use $'],
    ['cmd.exe', 'echo "{{params.v}}"', 'cannot carry ", % or a line break'],
    ['cmd.exe', 'x{{params.tool}} -v', 'must be the whole word'],
    ['cmd.exe', '{{params.tool}}x -v', 'must be the whole word'],
    ['cmd.exe', 'echo {{params.nl}}', 'line break'],
    ['cmd.exe', '{{params.v}}', 'command path contains'],
  ])('%s: %s is a render error', (shell, command, reason) => {
    const d = { env: {}, params: { ...v.params, dd: '--%', nl: 'a\nb' } };
    const err = renderError(() => renderCommand(command, d, shell));
    expect(err.message).toContain(reason);
  });
});
