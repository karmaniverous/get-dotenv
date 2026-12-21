/**
 * #104: what `renderCommand` refuses to render in each shell (Decisions 63,
 * 64, 67 and its addenda, and 68).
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

describe('render refusals per shell', () => {
  const v = { env: {}, params: { v: `it's "q" $x`, tool: 'node', e: '' } };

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
      'a $ or $name right before it',
    ],
    [
      '/bin/sh',
      'echo "$HO\\\n{{params.tool}}"',
      'a $ or $name right before it',
    ],
    ['/bin/bash', 'echo $\\\n{{params.tool}}', 'a $ or $name right before it'],
    ['/bin/sh', "echo $\\\n'{{params.tool}}'", "after a $'…' string"],
    ['/bin/bash', 'cat <\\\n<E\n{{params.tool}}\nE', 'after a heredoc'],
    ['/bin/bash', 'echo $\\\n(( {{params.tool}} ))', 'after an arithmetic'],
    [
      '/bin/bash',
      'echo \\\r\n{{params.tool}}',
      'a \\ before a carriage return',
    ],
    [
      '/bin/bash',
      'read arr[{{params.tool}}] <<< 1',
      'inside an array subscript',
    ],
    [
      '/bin/bash',
      'printf -v a[{{params.tool}}] %s x',
      'inside an array subscript',
    ],
    ['/bin/bash', '[ -v arr[{{params.tool}}] ]', 'inside an array subscript'],
    [
      '/bin/bash',
      'unset arr[x[1]+{{params.tool}}]',
      'inside an array subscript',
    ],
    ['/bin/bash', 'unset a[\\\n{{params.tool}}]', 'inside an array subscript'],
    [
      '/bin/bash',
      'read "arr"[{{params.tool}}] <<< 1',
      'inside an array subscript',
    ],
    [
      '/bin/bash',
      "read 'arr'[{{params.tool}}] <<< 1",
      'inside an array subscript',
    ],
    [
      '/bin/bash',
      'read ar"r"[{{params.tool}}] <<< 1',
      'inside an array subscript',
    ],
    [
      '/bin/bash',
      'read \\arr[{{params.tool}}] <<< 1',
      'inside an array subscript',
    ],
    [
      '/bin/bash',
      'read arr\\\n[{{params.tool}}] <<< 1',
      'inside an array subscript',
    ],
    [
      '/bin/bash',
      'printf -varr[{{params.tool}}] %s x',
      'inside an array subscript',
    ],
    ['/bin/bash', "unset 'arr[{{params.tool}}]'", 'inside an array subscript'],
    ['/bin/bash', 'unset "arr[{{params.tool}}]"', 'inside an array subscript'],
    [
      '/bin/bash',
      "printf -v 'a[{{params.tool}}]' %s x",
      'inside an array subscript',
    ],
    [
      '/bin/bash',
      'test -v "arr[{{params.tool}}]"',
      'inside an array subscript',
    ],
    ['/bin/bash', 'a[{{params.tool}}', 'inside an array subscript'],
    ['/bin/bash', '(read a[{{params.tool}}])', 'inside an array subscript'],
    ['/bin/bash', 'read a[1[]{{params.tool}}]', 'inside an array subscript'],
    ['/bin/bash', 'read \\a[{{params.tool}}]', 'inside an array subscript'],
    ['/bin/bash', 'read a\\[{{params.tool}}]', 'inside an array subscript'],
    ['/bin/bash', 'echo \\\n$(( {{params.tool}} ))', 'after an arithmetic'],
    ['/bin/bash', "echo 'a' \\\n$[{{params.tool}}]", 'after an arithmetic'],
    ['/bin/bash', 'read "a[ ;"{{params.tool}}]', 'inside an array subscript'],
    [
      '/bin/bash',
      'read {{params.tool}}[{{params.tool}}]',
      'inside an array subscript',
    ],
    [
      'pwsh',
      'node x`\n--% {{params.tool}}',
      'after the stop-parsing marker --%',
    ],
    ['pwsh', 'echo "$a1{{params.tool}}"', 'a $ or $name right before it'],
    ['pwsh', 'echo "$a_{{params.tool}}"', 'a $ or $name right before it'],
    ['pwsh', 'echo "$a?{{params.tool}}"', 'a $ or $name right before it'],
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
