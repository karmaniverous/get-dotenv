---
title: What's new in 8.3
---

# What's new in 8.3

8.3 lets the commands get-dotenv runs know their package, their environment and their arguments. A command with no placeholder runs exactly as in 8.2, and `$` handling is unchanged.

## New

- **Script params.** A script can declare positional `params` and takes exactly that many arguments: `getdotenv deploy-preview bali`. A wrong count prints the script's usage and exits 1.
- **Placeholders.** `{{pkg.…}}`, `{{env.…}}` and `{{params.…}}` are rendered in every command `cmd`, `batch` and the `aws` forward run, including scripts. Each value is quoted for the shell and its place in the command. Every other `{{…}}`, such as a Go template, is left alone.
- **PowerShell 7 on Windows by default.** The default Windows shell (`shell: true`, or no shell set) is now `pwsh.exe` when it is on `PATH`, and `powershell.exe` otherwise. pwsh passes arguments as written, so placeholders there meet fewer limits than on Windows PowerShell 5.1. See [Shell execution behavior](./shell.md#resolution-rules).
- **`pkg` per directory in `batch`.** Each target renders `{{pkg.…}}` from its own nearest `package.json`.
- **Exports for plugin authors** (`@karmaniverous/get-dotenv/cliHost`):
  - `resolveScript` and `ScriptUsageError`;
  - `renderCommand`, `RenderError` and `RenderData`;
  - `scriptSchema`, `scriptsTableSchema`, `scriptDefSchema`, `scriptParamsSchema` and `scriptParamNamePattern`;
  - a `verbatimArgs` option on `runCommand` and `runCommandResult`.

See [Scripts, params and placeholders](./scripts.md).

## Check before you upgrade

- **Literal placeholder text.** A command that already holds the literal text `{{pkg.…}}`, `{{env.…}}` or `{{params.…}}` now has it rendered. Write `\{{` to keep it literal. `{{.State}}`, `{{json .}}` and `{{pkg}}` are not placeholders and are untouched.
- **Script entries are checked when the config loads.** These were accepted in 8.2 and now make the config invalid, with an error naming the script:
  - a script name that is empty or holds whitespace (a script name is one word);
  - an entry that is neither a string nor an object with a string `cmd`;
  - a param name that is not an identifier, or that appears twice.

  Unknown keys in an object entry (a `description`, say) are still accepted and dropped.

- **`shell: true` in a script follows the root shell.** In a script entry or plugin config, `shell: true` now means the root shell when you name one (`--shell` or `rootOptionDefaults.shell`), not always the OS default. With no root choice nothing changes.
- **The default Windows shell may change.** On a machine with pwsh on `PATH`, commands and scripts that use the default shell now run under pwsh, which must be 7.3 or later. A project that needs Windows PowerShell 5.1 can still choose it, for one machine or for Windows only; see [Choosing a PowerShell on Windows](./shell.md#choosing-a-powershell-on-windows). POSIX is unchanged.
- **`plugins.batch.scripts` keep `params`.** Batch's own scripts now use the same schema as root scripts.
- **Where a placeholder can't go.** In a command that uses a placeholder, a placeholder placed after shell syntax the renderer doesn't track is a render error, as are a few values a shell can't carry where they sit. Examples are a backtick substitution, a heredoc, a comment, or a `$` or `@` beside a placeholder outside quotes on PowerShell. Commands without placeholders are not affected. See [Where a placeholder can't go](./scripts.md#where-a-placeholder-cant-go).

## Unchanged

- Commands without placeholders, and the script lookup by whole name.
- `resolveCommand` and `resolveShell`.
- `$` expansion: root scripts and typed commands reach the shell with `$` untouched, the `-c` alias value is dotenv-expanded, and `batch -c` is not.
- `runCommand` without `verbatimArgs` still strips matching outer quotes from shell-off arguments.
