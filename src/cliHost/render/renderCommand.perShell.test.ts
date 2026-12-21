/**
 * #104: what `renderCommand` writes for a placeholder in each shell's
 * contexts (Decisions 59, 63, 64 and 68). Refusals are in
 * renderCommand.refusals.test.ts.
 */
import { describe, expect, it } from 'vitest';

import { renderCommand } from './renderCommand';

describe('string insertion per shell', () => {
  const v = { env: {}, params: { v: `it's "q" $x`, tool: 'node', e: '' } };

  it.each([
    ['/bin/bash', 'echo {{params.v}}', `echo 'it'\\''s "q" $x'`],
    ['/bin/bash', "echo '{{params.v}}'", `echo 'it'\\''s "q" $x'`],
    ['/bin/bash', 'echo "{{params.v}}"', 'echo "it\'s \\"q\\" \\$x"'],
    ['/bin/bash', 'echo \\"{{params.tool}}', 'echo \\"node'],
    ['/bin/bash', 'echo {{params.e}}', "echo ''"],
    ['/bin/bash', 'ls f[0-9] {{params.tool}}', 'ls f[0-9] node'],
    ['/bin/bash', 'ls f[0-9]x[a] {{params.tool}}', 'ls f[0-9]x[a] node'],
    ['/bin/bash', 'x --s=x[0]=1 {{params.tool}}', 'x --s=x[0]=1 node'],
    ['/bin/bash', 'echo a[1]{{params.tool}}', 'echo a[1]node'],
    ['/bin/bash', 'echo a[ {{params.tool}}', 'echo a[ node'],
    ['/bin/bash', 'echo 1[{{params.tool}}]', 'echo 1[node]'],
    ['/bin/bash', 'echo a[;{{params.tool}}', 'echo a[;node'],
    ['/bin/bash', '(echo a[){{params.tool}}', '(echo a[)node'],
    ['/bin/bash', 'echo a.1[{{params.tool}}]', 'echo a.1[node]'],
    ['/bin/bash', 'x \\\n  {{params.tool}}', 'x \\\n  node'],
    ['/bin/bash', 'x "a\\\n{{params.tool}}"', 'x "a\\\nnode"'],
    ['/bin/bash', "x '\\\n{{params.tool}}'", "x '\\\nnode'"],
    ['/bin/bash', 'x \\\\\n{{params.tool}}', 'x \\\\\nnode'],
    ['pwsh', 'node x `\n{{params.tool}} y', "node x `\n'node' y"],
    ['pwsh', 'node x `\r\n{{params.tool}} y', "node x `\r\n'node' y"],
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
    ['cmd.exe', 'echo %\\{{params.tool}}%', 'echo %{{params.tool}}%'],
    ['cmd.exe', 'echo "%x{{params.tool}}"', 'echo "%xnode"'],
    ['/bin/bash', 'echo a#b ${HOME}/{{params.tool}}', 'echo a#b ${HOME}/node'],
    ['/bin/bash', 'echo "$HOME/{{params.tool}}"', 'echo "$HOME/node"'],
    ['pwsh', '$a += {{params.tool}} -v', "$a += & 'node' -v"],
    ['pwsh', '$a ??= {{params.tool}} -v', "$a ??= & 'node' -v"],
    ['pwsh', 'x\r{{params.tool}} -v', "x\r& 'node' -v"],
    ['pwsh', 'echo \\{{params.tool}}', 'echo {{params.tool}}'],
    ['pwsh', "echo '${{params.tool}}'", "echo '$node'"],
    [
      '/bin/bash',
      'echo $(date) "${HOME}" ${1} {{params.tool}}',
      'echo $(date) "${HOME}" ${1} node',
    ],
    ['/bin/bash', 'echo \\` a#b {{params.tool}}', 'echo \\` a#b node'],
    ['/bin/bash', "echo '`#' {{params.tool}}", "echo '`#' node"],
    ['pwsh', 'echo ${env:X} a-b {{params.tool}}', "echo ${env:X} a-b 'node'"],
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
});
