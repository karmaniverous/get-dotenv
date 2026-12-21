/**
 * #104: what `renderCommand` writes for a placeholder in each shell's
 * contexts, and what it refuses (Decisions 59, 63, 64, 67 and 68).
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
    ['/bin/bash', 'ls f[0-9] {{params.tool}}', 'ls f[0-9] node'],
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

  it.each([
    ['pwsh', 'echo $a{{params.tool}}', 'quote the word that holds it'],
    ['pwsh', "echo {{params.tool}}'x'", 'quote the word that holds it'],
    ['pwsh', 'echo `a{{params.tool}}', 'quote the word that holds it'],
    ['pwsh', 'echo "{{params.dd}}"', '--% as its stop-parsing marker'],
    ['pwsh', 'echo "-{{params.pct}}"', '--% as its stop-parsing marker'],
    ['pwsh', 'echo "USD ${{params.tool}}"', 'a $ or $name right before it'],
    [
      'pwsh',
      'echo \u201C${{params.tool}}\u201D',
      'a $ or $name right before it',
    ],
    [
      '/bin/bash',
      'echo "USD ${{params.tool}}"',
      'a $ or $name right before it',
    ],
    ['/bin/bash', 'echo ${{params.tool}}', 'a $ or $name right before it'],
    ['powershell.exe', 'echo a`n{{params.tool}}', 'a backtick escape'],
    ['cmd.exe', 'echo {{params.edit}} 50%', 'would reach into its value'],
    ['cmd.exe', 'echo "%{{params.one}}%"', 'would reach into its value'],
    ['cmd.exe', 'echo 5% "%{{params.one}}%"', 'would reach into its value'],
    ['cmd.exe', "echo \\{{env.a'b}} {{params.tool}}", 'must not hold a quote'],
    [
      '/bin/bash',
      "node x \\{{env.a'b}} {{params.tool}} '",
      'must not hold a quote',
    ],
    ['pwsh', 'echo \\{{env.a"b}} {{params.tool}}', 'must not hold a quote'],
    [
      '/bin/bash',
      'echo $(( {{params.tool}} ))',
      'after an arithmetic expansion',
    ],
    [
      '/bin/bash',
      'echo "$(( {{params.tool}} ))"',
      'after an arithmetic expansion',
    ],
    ['/bin/bash', 'echo $[ {{params.tool}} ]', 'after an arithmetic expansion'],
    ['/bin/bash', '(( {{params.tool}} ))', 'after a ((…)) command'],
    ['/bin/bash', '[[ {{params.tool}} -eq 1 ]]', 'after a [[…]] command'],
    ['/bin/bash', "#x'\necho {{params.tool}}", 'after a comment'],
    ['/bin/bash', "a;# it's\necho {{params.tool}}", 'after a comment'],
    ['/bin/bash', 'echo "$HO{{params.tool}}"', 'a $ or $name right before it'],
    ['/bin/bash', 'echo $HO{{params.tool}}', 'a $ or $name right before it'],
    ['pwsh', 'echo "$env:HO{{params.tool}}"', 'a $ or $name right before it'],
    ['pwsh', 'node x --% {{params.tool}}', 'after the stop-parsing marker --%'],
    [
      'pwsh',
      "node x '--%' {{params.tool}}",
      'after the stop-parsing marker --%',
    ],
    ['pwsh', "echo 'a'# don't\necho {{params.tool}}", 'after a comment'],
    ['pwsh', "echo a,# don't\necho {{params.tool}}", 'after a comment'],
    ['pwsh', 'echo a#b {{params.tool}}', 'after a comment'],
    ['pwsh', 'echo @\u2018\nx\n\u2019@ {{params.tool}}', 'after a here-string'],
    ['pwsh', 'echo @\u201Cx\u201D {{params.tool}}', 'after a here-string'],
    ['pwsh', 'echo ${a\u2019b} {{params.tool}}', 'after a ${…} variable'],
    ['powershell.exe', 'echo a`t{{params.tool}}', 'a backtick escape'],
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
    ['cmd.exe', 'echo %PATH:a={{params.tool}}%', 'would reach into its value'],
    [
      'cmd.exe',
      'echo "%PATH:a={{params.tool}}%"',
      'would reach into its value',
    ],
    ['powershell.exe', 'echo "$HOME {{params.tool}}"', 'must not use $'],
    ['powershell.exe', "echo $a'{{params.tool}}'", 'must not use $'],
    ['powershell.exe', 'echo "`n{{params.tool}}"', 'must not use $'],
    [
      '/bin/bash',
      'echo "$\\\n{{params.tool}}"',
      'after a \\ line continuation',
    ],
    ['/bin/sh', "echo $\\\n'{{params.tool}}'", 'after a \\ line continuation'],
    [
      '/bin/bash',
      'cat <\\\n<E\n{{params.tool}}\nE',
      'after a \\ line continuation',
    ],
    [
      '/bin/bash',
      'echo "$HO\\\r\n{{params.tool}}"',
      'after a \\ line continuation',
    ],
    ['/bin/bash', 'arr[{{params.tool}}]=1', 'after an array subscript'],
    ['/bin/bash', 'a=([{{params.tool}}]=1)', 'after an array subscript'],
    [
      '/bin/bash',
      'readonly -a q=(x [{{params.tool}}]+=1)',
      'after an array subscript',
    ],
    ['/bin/bash', 'echo "$ho{{params.tool}}"', 'a $ or $name right before it'],
    ['/bin/bash', 'echo "$_x{{params.tool}}"', 'a $ or $name right before it'],
    [
      'pwsh',
      'node x `\n--% {{params.tool}}',
      'after the stop-parsing marker --%',
    ],
    [
      'pwsh',
      'node x `\r\n--% {{params.tool}}',
      'after the stop-parsing marker --%',
    ],
    [
      'pwsh',
      'echo "$env:\u00C4{{params.tool}}"',
      'a $ or $name right before it',
    ],
    ['pwsh', 'echo "$\u00E9{{params.tool}}"', 'a $ or $name right before it'],
    ['pwsh', 'x "\\{{env.a\u201Cb}} {{params.tool}}"', 'must not hold a quote'],
    ['pwsh', 'x \\{{env.a`b}} {{params.tool}}', 'must not hold a quote'],
    ['/bin/bash', 'x \\{{env.a$b}} {{params.tool}}', 'must not hold a quote'],
    ['/bin/bash', 'x \\{{env.a#b}} {{params.tool}}', 'must not hold a quote'],
    ['/bin/bash', 'x \\{{env.a\\b}} {{params.tool}}', 'must not hold a quote'],
    ['cmd.exe', 'x \\{{env.a%b}} {{params.tool}}', 'must not hold a quote'],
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
        one: 'P',
      },
    };
    const err = renderError(() => renderCommand(command, d, shell));
    expect(err.message).toContain(reason);
  });
});
