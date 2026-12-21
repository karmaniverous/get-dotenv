---
title: Scripts, params and placeholders
---

# Scripts, params and placeholders

Any command get-dotenv runs for you can read your package, your environment and its own arguments. This applies to a command typed with `cmd`, `batch` or `aws`, and to one taken from a `scripts` entry:

```json
{
  "scripts": {
    "deploy-preview": {
      "cmd": "git push -f origin HEAD:refs/heads/preview/{{params.target}}",
      "params": ["target"]
    },
    "switch-release": "git switch release/{{pkg.version}}"
  }
}
```

```bash
getdotenv deploy-preview bali                     # git push -f origin HEAD:refs/heads/preview/bali
getdotenv batch -r ../ -g 'api-*' switch-release  # each repo switches to its own release branch
getdotenv cmd echo '{{env.API_URL}}'              # https://example.test
```

get-dotenv ships the mechanism, not the scripts: keep yours in your own `getdotenv.config.*`.

## Scripts

A `scripts` table maps a name to a command. An entry is a string, or an object `{ cmd, shell?, params? }`:

- `cmd`: the command.
- `shell`: the shell to run it with: `false` for none, `true` for the root shell (the OS default unless one is named), or a shell path or name. An object entry without `shell` runs with the shell off. A string entry uses the root `--shell` setting.
- `params`: the names of its positional arguments (see below).

A script name is one word: a name that is empty or holds whitespace is refused when the config loads. So is an entry that is neither a string nor a valid object, for example `{ "cmd": 1 }` or a param name that is not an identifier. The error names the script. Unknown keys in an object entry (a `description`, say) are dropped, not refused.

The root `scripts` table serves `cmd`, the default command, the `-c` alias and `batch`. When `plugins.batch.scripts` is set, `batch` uses it in place of the root table. Only the table's own keys are script names, so `getdotenv toString` runs `toString` as typed.

## Params

A script that declares `params` takes exactly that many positional arguments, which bind to the names in order:

```bash
getdotenv cmd deploy-preview bali
getdotenv deploy-preview bali        # cmd is the default command
getdotenv -c 'deploy-preview bali'   # the -c alias
getdotenv batch deploy-preview bali  # in each batch target
```

A missing or extra argument is a usage error. get-dotenv prints the script's usage and exits 1 with nothing run:

```text
script "deploy-preview" takes 1 argument, got 0. Usage: deploy-preview <target>
```

How the command is looked up:

1. The whole input is looked up first, exactly as in 8.2.1. If it names a script without params, that script runs. If it names a script with params, that is the usage error above, since no arguments were given.
2. If the whole input names no script, the first word is looked up. It matches only a script that declares params, and the remaining words are its arguments.
3. Anything else runs as typed.

So a script without params is found only by its whole name. With a param-less script `tsc`, `getdotenv cmd tsc --noEmit` runs `tsc --noEmit` as typed, as before. Params are positional only: there are no `--name` flags.

The words come from the positionals. For a string (the `-c` value or `batch -c`), they come from the shell-off tokenizer, so `getdotenv -c 'greet "two words"'` passes `two words` as one argument.

## Placeholders

A placeholder is `{{`, optional spaces, a root, one or more `.key` segments, optional spaces and `}}`. There are three roots:

| Placeholder    | Value                                                                                                                                                                                                                 |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{{pkg.…}}`    | A field of the nearest `package.json` at or above the run directory: the current directory for `cmd` and `aws`, each target directory for `batch`. It is read only when the command uses a `pkg` placeholder.         |
| `{{env.…}}`    | A variable of the child's environment: `process.env` with the loaded dotenv values over it, as the child gets it. On Windows, keys match without regard to case. For `aws`, see [aws](./shipped/aws.md#placeholders). |
| `{{params.…}}` | An argument bound to one of the script's `params`.                                                                                                                                                                    |

A key is any run of characters other than whitespace, `.`, `{` and `}`, so `{{pkg.scripts.build:watch}}` is a placeholder. Nested keys walk into objects: `{{pkg.repository.url}}`.

**Everything else is left alone.** Any other `{{…}}` reaches the command as written: Go templates for docker, gh or kubectl (`docker inspect -f '{{.State.Status}}'`, `gh … --template '{{range .}}{{.title}}{{end}}'`), `{{json .}}`, and `{{pkg}}`, `{{env}}` or `{{params}}` with no key.

**Escape.** `\{{` before a placeholder gives it literally, with the backslash removed: `getdotenv cmd echo '\{{env.API_URL}}'` prints `{{env.API_URL}}`. A backslash before any other `{{` is left alone. In a command run with a shell, the escaped text must not hold a quote, backtick, `$`, `%`, `#` or backslash.

**Values.** A string goes in as is, and a number or boolean as its JSON text. An empty string is a value. These are render errors:

- a placeholder with no value: a misspelled `{{pkg.verison}}`, an unset `{{env.X}}`, a `{{params.x}}` the script doesn't declare (always, for a typed command), or any `{{pkg.…}}` when there is no `package.json`;
- a value that is `null`, an array or an object, such as `{{pkg.repository}}` when `repository` is an object.

A render error names the placeholder and the command as written, never a value, and exits 1 with nothing run:

```text
cannot render {{env.NOPE}} in command "echo {{env.NOPE}}": it has no value
```

In `batch`, a render error fails only its directory. A usage error fails the whole batch before any directory runs.

## How values are quoted

Each value is inserted so the shell reads it back as written, wherever it sits. A value holding spaces, quotes, `$`, backticks or `%` is one literal argument; it is never run.

**Argv, or the shell off.** `batch` positionals, `aws` forwarding, and `cmd` positionals with the shell off are argv: each token is one argument, so the value goes in as is. With a shell, the token is then quoted for the shell as a whole. A string run with the shell off (a script with `"shell": false`, `--shell-off -c …`) is split into tokens first, and each token is then rendered the same way. A token that was only a placeholder and renders empty stays one empty argument.

**Node `-e` with the shell off.** A typed `node -e <code>` keeps its code as one argument, with one layer of outer quotes removed, as in 8.2. The check runs before rendering: a placeholder's value goes in as is (`node -e {{env.CODE}}` passes `CODE` exactly), and a command whose program is itself a placeholder (`{{env.NODE_BIN}} -e …`) is not treated as an eval, so its code is split like any other string.

**A string, with a shell.** A script's `cmd`, the `-c` value, `batch -c`, and `cmd` positionals with a shell (joined with spaces, as written) are strings. The renderer reads the string with the shell's own quoting rules and quotes each value for where it sits:

| Shell                                 | Outside quotes                                                                                                   | Inside `'…'`                   | Inside `"…"`                                                 |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------ |
| POSIX (bash, sh, zsh, Git Bash)       | Single-quoted when it needs it, joined to the text around it: `release/{{pkg.version}}` gives `release/8.3.0`    | `'` becomes `'\''`             | `\` before each `\`, `"`, `$` and backtick                   |
| PowerShell (`pwsh`, `powershell.exe`) | The whole word holding the placeholder becomes one single-quoted string; in command position it is run with `& ` | each single quote doubled      | a backtick before each backtick, `$` and `"`                 |
| `cmd.exe`                             | Argv-quoted, with `^` before each metacharacter. In command position the word must be the placeholder alone.     | `'` is not a quote: as outside | As is. A value holding `"`, `%` or a line break is an error. |

So `git commit -m "Release {{pkg.version}}"` gives the message `Release 8.3.0` on every shell, `{{pkg.version}}-rc` is one argument, and `{{params.tool}} --version` runs the tool on every shell.

Each PowerShell limits what can share a word with a placeholder, and breaking a limit is a render error. On `pwsh`, a word holding a placeholder outside quotes must not also hold a quote, a backtick, `$`, `@`, a comma, `<` or `>`, and the error asks you to quote the word. Windows PowerShell 5.1 (`powershell.exe`, the default Windows shell where pwsh is not installed) re-quotes a native command's arguments by its own rules, so there a word holding a placeholder, quoted or not, is rebuilt from the argument it means and quoted again. A word there may hold quotes (read as quoting, as PowerShell would), and a value may hold `"`. Such a word must not use `$`, `@`, a comma, `<`, `>` or a backtick escape outside quotes, or `$` or a backtick inside `"…"`.

### Where a placeholder can't go

The renderer follows each shell's quoting, not every piece of its syntax. A placeholder that comes after syntax it doesn't track is a render error:

```text
cannot render {{env.API_URL}} in command "echo `date` {{env.API_URL}}": it comes after a backtick command substitution, where the renderer can't tell how the shell will read it
```

- **POSIX:**
  - backticks;
  - `${…}` holding more than a plain name;
  - `$(…)` inside `"…"`;
  - arithmetic: `$((…))`, `$[…]`, `((…))`, `[[…]]`, an array subscript in an assignment (`name[…]=`);
  - `$'…'`, heredocs and comments.
- **PowerShell:**
  - `$(…)` inside `"…"`;
  - `${…}` holding a quote or backtick;
  - here-strings;
  - any unquoted `#`;
  - the stop-parsing marker `--%`.
- **`cmd.exe`:** a `%name%` or `%name:…%` that reaches into a value.
- **POSIX and PowerShell:** a placeholder right after `$` or `$name` (on PowerShell, inside `"…"`), where the shell would expand it together with the name. Outside quotes on PowerShell, the word rule above applies instead.

Move the placeholder before that syntax, or into a command of its own (`echo "{{env.X}}" && echo "$(date)"` works).

### Commands that evaluate their arguments

The renderer models how the shell parses the command line, not what a command does with its arguments. A value passed to a command that evaluates it is evaluated:

- `eval`, `let`, `bash -c` and `sh -c`;
- PowerShell's `Invoke-Expression`;
- `declare -i`, `typeset -i` and `local -i`;
- `read`, `unset`, `printf -v`, `test -v`, `declare` and `local` given a `name[…]`, whose subscript bash reads as arithmetic.

Don't fill their arguments with values you don't trust, just as you wouldn't with `$VAR`. For filters such as `jq`, pass the value through the tool's own argument (`jq --arg`) rather than splicing it into the filter.

## Placeholders on the command line

Placeholders are rendered by get-dotenv, not by your shell, so the shell you type in must pass them through:

- **bash, zsh:** `{{env.X}}` and `release/{{pkg.version}}` pass as typed. Single-quote them anyway when they sit next to other shell syntax.
- **PowerShell:** single-quote them. Unquoted, PowerShell reads `{{…}}` as a script block: `getdotenv cmd echo '{{env.X}}'`.

Scripts in config never pass through your shell, so they need no extra quoting.

With a shell, `cmd` joins its positionals with spaces and hands them to the shell as written, as in 8.2.1. A quote inside one positional (`getdotenv cmd echo "it's {{env.X}}"`) reaches the shell unbalanced. Use the `-c` alias or a script for anything with quotes.

## Secrets and logs

A value rendered into a command is visible wherever the command is:

- `--debug` and `GETDOTENV_DEBUG` print the command get-dotenv spawns, rendered, on the `[getdotenv:run] exec` line. The `*** command ***` line and the `batch` `CMD:` headers show the command as written, before rendering.
- The rendered command shows in the OS process list while it runs.

For secrets, prefer `$VAR` (or `$env:VAR` on PowerShell), which the shell expands in the child, over `{{env.VAR}}`.

`$` handling is unchanged from 8.2.1. Rendering is the last step before the spawn, and inserted values are not `$`-expanded. A value that dotenv expansion produced earlier (the `-c` value, `plugins.batch.scripts`) and that itself holds a placeholder is rendered too.

## Nested getdotenv

A command can run another `getdotenv`, for example in a subfolder with its own `.env`. To have the inner call render a placeholder against its own environment, escape it in the outer command as `\{{env.FOO}}`. The outer call then passes `{{env.FOO}}` on for the inner one to render. In a config script, `$FOO` already reaches the shell untouched:

```json
{
  "scripts": {
    "inner-url": "cd inner && getdotenv -c 'echo inner=$API_URL \\{{env.API_URL}}'"
  }
}
```

`getdotenv inner-url` prints the inner `.env`'s `API_URL` twice. A `-c` value and `plugins.batch.scripts` are dotenv-expanded first, so there write `\$FOO` to defer `$FOO` to the inner call. Typed in bash inside double quotes, getdotenv must receive `\$` and `\{{`, which takes `\\\$` and `\\{{`:

```bash
getdotenv -c "echo outer=\$API_URL; cd inner && getdotenv -c 'echo inner=\\\$API_URL \\{{env.API_URL}}'"
# outer=https://outer.test
# inner=https://inner.test https://inner.test
```

## For plugin authors

`@karmaniverous/get-dotenv/cliHost` exports the pieces `cmd`, `batch` and `aws` use:

- `resolveScript(scripts, input)`: the lookup above. Returns `{ script, params }` or `{ command }`, and throws `ScriptUsageError`.
- `renderCommand(command, data, shell)`: renders a string or argv. It throws `RenderError`.
- `scriptSchema`, `scriptsTableSchema` and their parts: validate a plugin's own `scripts` the way the host does.
- `runCommand(command, shell, { verbatimArgs: true })`: passes shell-off argv as given. Without it, matching outer quotes are stripped from each argument, which would change a rendered value.

See [Executing commands](./authoring/exec.md#scripts-params-and-placeholders).
