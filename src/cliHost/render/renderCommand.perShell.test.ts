/**
 * #104: what `renderCommand` writes for a placeholder in each shell's
 * contexts, and what it refuses (Decisions 59, 63 and 64).
 */
import { describe, expect, it } from 'vitest';

import { RenderError } from './placeholders';
import { renderCommand } from './renderCommand';

const renderError = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    if (err instanceof RenderError) return err;
    throw err;
  }
  throw new Error('expected a RenderError');
};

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
    ['pwsh', 'echo \u2018{{params.v}}\u2019', `echo \u2018it''s "q" $x\u2019`],
    [
      'pwsh',
      'echo \u201C{{params.v}}\u201D',
      'echo \u201Cit\'s `"q`" `$x\u201D',
    ],
    ['pwsh', 'echo "`${{params.tool}}"', 'echo "`$node"'],
    ['pwsh', 'x\n{{params.tool}} -v', "x\n& 'node' -v"],
    ['pwsh', '$a = {{params.tool}} -v', "$a = & 'node' -v"],
    ['powershell.exe', 'echo a`-{{params.tool}}', "echo 'a-node'"],
    ['/bin/bash', 'echo \\${{params.tool}}', 'echo \\$node'],
    ['/bin/bash', "echo '${{params.tool}}'", "echo '$node'"],
    ['/bin/bash', 'echo $\\{{params.tool}}', 'echo ${{params.tool}}'],
    ['cmd.exe', 'echo %PATH:a=b% {{params.tool}}', 'echo %PATH:a=b% ^"node^"'],
    ['cmd.exe', 'echo 5%{{params.tool}} x:y%', 'echo 5%^"node^" x:y%'],
    ['cmd.exe', 'echo {{params.tool}}%PATH:a=b%', 'echo ^"node^"%PATH:a=b%'],
    ['pwsh', "echo '${{params.tool}}'", "echo '$node'"],
    [
      '/bin/bash',
      'echo $(date) "${HOME}" ${1} {{params.tool}}',
      'echo $(date) "${HOME}" ${1} node',
    ],
    ['/bin/bash', 'echo \\` a#b {{params.tool}}', 'echo \\` a#b node'],
    ['/bin/bash', "echo '`#' {{params.tool}}", "echo '`#' node"],
    ['pwsh', 'echo ${env:X} a#b {{params.tool}}', "echo ${env:X} a#b 'node'"],
    ['/bin/bash', 'echo "${@}" < f {{params.tool}}', 'echo "${@}" < f node'],
    [
      'pwsh',
      "x # it's\necho \\{{params.tool}}",
      "x # it's\necho {{params.tool}}",
    ],
    ['pwsh', 'echo "`$(x)" {{params.tool}}', 'echo "`$(x)" \'node\''],
    ['pwsh', "echo '$(x)' $(y) {{params.tool}}", "echo '$(x)' $(y) 'node'"],
    [
      '/bin/bash',
      'echo $\\{{params.tool}}{{params.tool}}',
      'echo ${{params.tool}}node',
    ],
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
    ['pwsh', 'echo "-{{params.pct}}"', '--% as its stop-parsing marker'],
    ['pwsh', 'echo "USD ${{params.tool}}"', 'a $ right before it'],
    ['pwsh', 'echo \u201C${{params.tool}}\u201D', 'a $ right before it'],
    ['/bin/bash', 'echo "USD ${{params.tool}}"', 'a $ right before it'],
    ['/bin/bash', 'echo ${{params.tool}}', 'a $ right before it'],
    ['powershell.exe', 'echo a`n{{params.tool}}', 'a backtick escape'],
    ['cmd.exe', 'echo {{params.edit}} 50%', 'variable edit'],
    ['/bin/bash', 'echo "$(echo "{{params.tool}}")"', 'after a $(…) inside'],
    ['/bin/bash', 'echo `echo {{params.tool}}`', 'after a backtick'],
    ['/bin/bash', "echo $'a' {{params.tool}}", "after a $'…' string"],
    ['/bin/bash', 'cat <<E\n{{params.tool}}\nE', 'after a heredoc'],
    ['/bin/bash', "x # it's\necho {{params.tool}}", 'after a comment'],
    ['/bin/bash', 'echo ${X:-{{params.tool}}}', 'after a ${…} expansion'],
    ['pwsh', 'echo "$(echo \'{{params.tool}}\')"', 'after a $(…) inside'],
    ['pwsh', "echo @'\nit's {{params.tool}}\n'@", 'after a here-string'],
    ['pwsh', 'echo @"\nx\n"@ {{params.tool}}', 'after a here-string'],
    ['pwsh', "x # it's\necho {{params.tool}}", 'after a comment'],
    ['pwsh', "x <# it's #> {{params.tool}}", 'after a comment'],
    ['pwsh', "echo ${a'b} {{params.tool}}", 'after a ${…} variable'],
    ['powershell.exe', "x # it's\necho {{params.tool}}", 'after a comment'],
    ['cmd.exe', 'echo %PATH:a={{params.tool}}%', 'variable edit'],
    ['cmd.exe', 'echo "%PATH:a={{params.tool}}%"', 'variable edit'],
    ['powershell.exe', 'echo "$HOME {{params.tool}}"', 'must not use $'],
    ['powershell.exe', "echo $a'{{params.tool}}'", 'must not use $'],
    ['powershell.exe', 'echo "`n{{params.tool}}"', 'must not use $'],
    ['cmd.exe', 'echo "{{params.v}}"', 'cannot carry ", % or a line break'],
    ['cmd.exe', 'x{{params.tool}} -v', 'must be the whole word'],
    ['cmd.exe', '{{params.tool}}x -v', 'must be the whole word'],
    ['cmd.exe', 'echo {{params.nl}}', 'line break'],
    ['cmd.exe', '{{params.v}}', 'command path contains'],
  ])('%s: %s is a render error', (shell, command, reason) => {
    const d = {
      env: {},
      params: {
        ...v.params,
        dd: '--%',
        nl: 'a\nb',
        pct: '-%',
        edit: '%PATH:a=',
      },
    };
    const err = renderError(() => renderCommand(command, d, shell));
    expect(err.message).toContain(reason);
  });
});
