/**
 * Shared shell test data: arguments built to break out of a shell's quoting,
 * and a Node command that prints its argv as ASCII-only JSON.
 */

/**
 * Arguments built to break out of a shell's quoting (review 5916926264 #1,
 * #2): PowerShell's curly single quotes and `--%`, command substitution,
 * escapes, separators, line breaks, empty and blank arguments, trailing
 * backslashes, variable references and quotes.
 */
export const HOSTILE = [
  'x\u2019; Write-Output PWNED; \u2019',
  '\u2018',
  '\u2019',
  '\u201A',
  '\u201B',
  "'",
  "it's",
  '--%',
  'x|hostname;#',
  '$(whoami)',
  '${env:PATH}',
  '`t',
  '`',
  ';',
  '&',
  '|',
  'a && echo PWNED',
  'line1\nline2',
  'cr\r\nlf',
  '',
  ' ',
  '\t',
  'tail\\',
  'a b\\',
  'a\\\\b',
  '%PATH%',
  '%PATH%x',
  '!PATH!',
  '"',
  '\\"',
  'q"r',
  'a "b" c',
  '"quoted words"',
  'a"b & echo PWNED',
  '^',
  '<in>',
  '(x)',
  '{y}',
  '@z',
  '#c',
  '-a.b',
  '-foo:bar',
  '\u00e9',
  '\u201C\u201D',
];

// Prints argv as JSON with every non-ASCII character escaped, so the
// comparison is exact whatever the console code page.
export const printArgvAscii = [
  process.execPath,
  '-e',
  'console.log(JSON.stringify(process.argv.slice(1)).replace(/[\\u0080-\\uffff]/g,(c)=>"\\\\u"+c.charCodeAt(0).toString(16).padStart(4,"0")))',
];
