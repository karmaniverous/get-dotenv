---
title: cmd
---

# Shipped Plugins: cmd

Execute a single command under the current dotenv context. Includes a convenient parent‑level `-c, --cmd <command...>` alias so npm script flags apply to getdotenv rather than the inner shell command.

## Import paths

```ts
// Recommended: plugins barrel (shares type identity with cliHost)
import { cmdPlugin } from '@karmaniverous/get-dotenv/plugins';
```

Per‑plugin subpaths remain available when needed:

```ts
import { cmdPlugin } from '@karmaniverous/get-dotenv/plugins/cmd';
```

## Command

```bash
getdotenv cmd [command...]
```

Positional tokens are used as the command payload. The plugin looks the command up in the scripts table (a script, with its arguments when it declares `params`), renders its placeholders, and executes the child with:

- Explicit env injection: `{ ...process.env, ...ctx.dotenv }`
- `stdio`: inherits by default; enable capture with `--capture` or `GETDOTENV_STDIO=pipe`
- Shell resolution: uses the scripts table when present; object-form scripts `{ cmd, shell }` require an explicit `shell` (omission currently results in shell-off rather than inheriting the root shell)

Shell-off note: when `--shell-off` is active and you run `node -e/--eval`, the runner preserves argv tokens (and normalizes one layer of outer quotes on the code argument) to avoid lossy re-tokenization across platforms. This check runs before placeholders are rendered: a placeholder's value in the code argument goes in as is, and a command whose program is a placeholder (`{{env.NODE_BIN}} -e …`) is not treated as an eval. See [Scripts, params and placeholders](../scripts.md#how-values-are-quoted).

## Parent alias

The alias allows:

```bash
getdotenv -c 'echo $APP_SETTING'
```

Prefer the alias for npm scripts so flags after `--` are routed to getdotenv:

```json
{ "scripts": { "print": "getdotenv -c 'echo $APP_SETTING'" } }
```

Then:

```bash
npm run print -- -e dev
```

The alias is the `cmd` subcommand by another name: it runs the cmd action's code path, with the same options bag (createCli `rootOptionDefaults`, config `scripts`), the same `afterResolve` scoping and the same exit codes. When no explicit subcommand is in subcommand position, a parse that gives the alias dispatches to `cmd` (even where `cmd` is not the default subcommand). The variadic alias takes every token up to the next option, so a subcommand name inside its value is just part of the command: `getdotenv -c echo init` runs `echo init`.

Expansion: the alias value is joined with spaces and dotenv-expanded against `process.env` once the context is loaded, unless expansion is off. Config `plugins.cmd.expand` beats the factory's `optionAlias.expand`; both default to `true`.

Conflict guard: Supplying both the alias and positional `cmd` arguments in the same invocation (e.g. `getdotenv -c echo -e dev cmd x`) is a usage error: it prints `--cmd option conflicts with cmd subcommand.` (named after the alias's option) and exits 1.

Exit codes: `cmd`, the default command and the alias exit with the child's exit code. Under the default Windows shell, `pwsh -Command` and `powershell.exe -Command` report any failure as 1, so the original code is lost there; run with `--shell-off` (or a POSIX shell) to keep it.

## Quoting and eval snippets

- On POSIX, prefer single quotes around `$VAR` to avoid outer‑shell expansion.
- On PowerShell, single quotes are literal; use double quotes for interpolation.
- For Node eval snippets, quote the entire payload so Commander doesn’t treat `-e/--eval` as getdotenv’s `--env`.

Examples:

```bash
getdotenv --cmd 'node -e "console.log(process.env.APP_SETTING ?? \"\")"'
getdotenv --shell-off cmd node -e "console.log(process.env.APP_SETTING ?? '')"
```

## Configuration

You can configure the `cmd` plugin in `getdotenv.config.*` under `plugins.cmd`.

- `expand?: boolean` — Whether to expand the parent alias value (`--cmd ...`) against the process environment. Default: `true`.

Note: The `expand` option applies only to the parent alias; positional arguments to the `cmd` subcommand are never expanded by the plugin (the shell governs them).

## Diagnostics

Use `--trace [keys...]` to print concise lines to stderr before spawning the child, indicating the origin and value composition for each key. Useful in CI and for debugging overlays.

## Params and placeholders

A script that declares `params` takes exactly that many arguments, and any command `cmd` runs can use `{{pkg.…}}`, `{{env.…}}` and `{{params.…}}`. See [Scripts, params and placeholders](../scripts.md) for the full rules.

```json
{
  "scripts": {
    "deploy-preview": {
      "cmd": "git push -f origin HEAD:refs/heads/preview/{{params.target}}",
      "params": ["target"]
    }
  }
}
```

```bash
getdotenv cmd deploy-preview bali   # git push -f origin HEAD:refs/heads/preview/bali
getdotenv deploy-preview bali       # the same: cmd is the default command
getdotenv cmd echo '{{pkg.version}}'
```

- `pkg` is the nearest `package.json` at or above the current directory.
- With a shell, typed positionals are joined with spaces as written and rendered as one string; with `--shell-off`, each positional is one argument and a value goes in as is.
- A wrong argument count prints the script's usage, and a placeholder with no value is a render error. Either way `cmd` exits 1 with nothing run.
- `--debug` prints the command as written on the `*** command ***` line, and the rendered command on the `[getdotenv:run] exec` line.

## Scripts table and shell overrides

Commands may resolve via `scripts[name]`; only the table's own keys are script names, so `getdotenv toString` runs `toString` as typed. When `scripts[name]` is the object form `{ cmd, shell }`, the effective shell is `scripts[name].shell`, where `true` follows the root shell (`--shell` or `rootOptionDefaults.shell`, else the OS default); when omitted, the script runs with shell-off rather than inheriting the root shell:

```json
{
  "scripts": {
    "bash-only": { "cmd": "echo $SHELL && echo OK", "shell": "/bin/bash" },
    "plain": { "cmd": "node -v", "shell": false }
  }
}
```

Then:

```bash
getdotenv cmd bash-only
getdotenv cmd plain
```
