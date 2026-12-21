---
title: Executing Shell Commands
---

# Authoring Plugins: Executing Shell Commands

For an overview of default shells and quoting across platforms, see [Shell execution behavior](../shell.md). The host normalizes `--shell` defaults to `/bin/bash` on POSIX and, on Windows, `pwsh.exe` when it is on `PATH` or else `powershell.exe`, unless explicitly overridden, and CLI‑driven plugins should usually honor the root shell (with rare per‑script overrides).

There are two distinct patterns for plugins that run shell commands:

1. CLI‑driven (cmd/batch‑like): the user types arbitrary commands; a scripts table helps encapsulate frequently used commands.
2. Tool‑invocation inside a plugin: the plugin calls an external tool (e.g., docker) with env/config‑derived overrides; scripts are typically not relevant.

This guide explains expansion timing (including dotenv‑style expansion of CLI flag values and config slices), shell selection, child environment composition, capture/diagnostics, quoting, and safety, with minimal patterns you can copy.

## Where expansion happens

- Plugin config slices (`plugins.<mount-path>`, including any `scripts` table inside one) are interpolated by the host before your plugin runs. Interpolation uses dotenv syntax against `{ ...ctx.dotenv, ...process.env }` (process.env wins), so these values arrive pre‑expanded once. Treat them as final; avoid re‑expanding to prevent surprises.
- The root `scripts` table is not interpolated: its commands reach the shell with `$` untouched, and the shell expands `$VAR` in the child.
- Placeholders (`{{pkg.…}}`, `{{env.…}}`, `{{params.…}}`) are not expansion. `renderCommand` replaces them as the last step before the spawn, and their values are not `$`-expanded. See [Scripts, params and placeholders](#scripts-params-and-placeholders).
- Runtime inputs (argv/flags you parse): you choose. If you want pre‑expansion, call a dotenv expander once (e.g., `dotenvExpandFromProcessEnv`); otherwise rely on the shell to expand. Document the behavior so users understand quoting implications.
- Built‑in parity note:
  - The parent‑level alias (`--cmd 'node -e "…"'`) expands the alias value once before execution.
  - The `cmd` subcommand’s positional tokens are not pre‑expanded; the shell (or lack of shell) governs expansion.

### Expanding environment references in plugin flag values

Downstream users of third‑party plugins often want to reference values from the current dotenv context inside command-line option values, for example: `getdotenv aws dynamodb migrate --table-name '${TABLE_NAME}'`.

Important: the host does not automatically dotenv-expand arbitrary plugin flag values. This differs from config-derived strings (which the host interpolates before your plugin runs using `dotenvExpandAll`/`interpolateDeep`) and from selected root flags which explicitly install an `argParser` (see [`src/cliHost/attachRootOptions.ts`](../../src/cliHost/attachRootOptions.ts)).

If you want this UX, you must expand the option value yourself, and you should document the quoting rules so users don’t accidentally expand in the outer shell before your plugin sees the raw `$VAR`/`${VAR}` expression.

Recommended strategies:

- Action-time expansion (ctx-aware; recommended): expand using `{ ...process.env, ...ctx.dotenv }` so the resolved dotenv context takes precedence, and so the behavior does not depend on `loadProcess` being enabled.
- Parse-time expansion (process-only; niche): use `.argParser(dotenvExpandFromProcessEnv)` only when you explicitly want to expand against the parent process environment. The shipped cmd plugin alias uses the same process-only expansion, applied in its action once the context is loaded ([`src/plugins/cmd/defaultAction.ts`](../../src/plugins/cmd/defaultAction.ts)), and it’s appropriate for “expand with whatever the current process already has” semantics.

#### Action-time expansion (ctx-aware; recommended)

This is the most reliable approach for plugins, because it expands against the resolved get-dotenv context even when `loadProcess` is OFF (which is common for safety).

```ts
import { dotenvExpand } from '@karmaniverous/get-dotenv';
import { definePlugin } from '@karmaniverous/get-dotenv/cliHost';

export const dynamodbMigratePlugin = () =>
  definePlugin({
    ns: 'migrate',
    setup(cli) {
      cli
        .requiredOption(
          '--table-name <string>',
          'DynamoDB table name (dotenv-expanded against ctx.dotenv)',
        )
        .action((_args, opts) => {
          const ctx = cli.getCtx();
          const raw = String((opts as { tableName?: unknown }).tableName ?? '');

          // Prefer ctx-aware expansion: ctx.dotenv overrides parent process.env.
          const expanded =
            dotenvExpand(raw, { ...process.env, ...ctx.dotenv }) ?? raw;

          if (!expanded) {
            throw new Error(
              'Missing --table-name (or it expanded to an empty string). ' +
                "If you intended to reference an env var, pass it as '${NAME}' and ensure NAME exists in the resolved dotenv context.",
            );
          }

          // Use expanded value (do not re-expand config-derived strings here)
          console.log(`migrating table=${expanded}`);
        });
    },
  });
```

Notes:

- `dotenvExpand` is implemented in [`src/dotenv/dotenvExpand.ts`](../../src/dotenv/dotenvExpand.ts).
- `dotenvExpand('$MISSING')` returns `undefined` (isolated missing var), while embedded missing vars usually collapse to `''` inside a larger string. Decide whether your plugin should treat “missing” as an error (recommended for required flags) or as a best-effort expansion.
- If you want a default/fallback value, document the supported syntax to your users: `${NAME:default}` (or `$NAME:default`).

#### Using dotenvExpand as an option parser (when it is and isn’t appropriate)

Commander lets you attach a parser to an option:

```ts
cli.option(
  '--name <string>',
  'example',
  (value: string) => value.trim(), // parser
);
```

You can wire a dotenv expander there, but it is important to understand **what env it runs against and when**:

- Parsers run at **parse time**, before the host resolves the dotenv context or calls `resolveAndLoad`.
- The default `dotenvExpand(value)` uses **`process.env` only**, not `{ ...process.env, ...ctx.dotenv }`.

This means:

- `cli.option('--table-name <string>', '...', dotenvExpand)` expands against the parent process env, not the resolved get‑dotenv context.
- You cannot make a parser see `ctx.dotenv`, because `ctx` does not exist yet while Commander is parsing argv.

This behavior is sometimes exactly what you want, but only in **niche, process‑only cases**.

Recommended guidelines:

- For **root‑level, process‑only flags** (like the shipped cmd parent alias), it is fine to use `dotenvExpandFromProcessEnv` in a parser:

  ```ts
  import { dotenvExpandFromProcessEnv } from '@karmaniverous/get-dotenv';

  parentCmd
    .option(
      '--cmd <command...>',
      'alias of cmd subcommand (dotenv-expanded against process.env)',
    )
    .argParser(dotenvExpandFromProcessEnv);
  ```

  This clearly states the semantics: “expand with whatever is in `process.env` right now,” and matches the shipped behavior.

- For **plugin options that should see the resolved dotenv context**, **do not** use `dotenvExpand` as a parser. Instead, expand at action time against `{ ...process.env, ...ctx.dotenv }` as shown earlier:

  ```ts
  cli
    .ns('migrate')
    .requiredOption('--table-name <string>', 'DynamoDB table name')
    .action((_args, opts) => {
      const ctx = cli.getCtx();
      const raw = String((opts as { tableName?: unknown }).tableName ?? '');
      const envRef = { ...process.env, ...ctx.dotenv };
      const expanded = dotenvExpand(raw, envRef) ?? raw;
      // ...
    });
  ```

  This keeps behavior independent of `loadProcess` and ensures plugin flags see the same composed env your subprocess will receive.

In short:

- **Parse‑time expansion** with `.argParser(dotenvExpandFromProcessEnv)` is appropriate only when you intentionally want “process‑only” semantics and you document that clearly.
- **Action‑time expansion** with `dotenvExpand(value, { ...process.env, ...ctx.dotenv })` is the right choice for most plugins, because it is ctx‑aware and runs after the host has built the final dotenv context.

##### Small reusable helper (docs pattern)

If you have multiple options that should support `${NAME}`-style expansion, consider a tiny helper for your plugin:

```ts
import { dotenvExpand, type ProcessEnv } from '@karmaniverous/get-dotenv';
import type { GetDotenvCliPublic } from '@karmaniverous/get-dotenv/cliHost';

type ExpandMode = 'strict' | 'best-effort';

function expandFlagValue(
  cli: GetDotenvCliPublic,
  raw: unknown,
  mode: ExpandMode,
): string {
  const value = String(raw ?? '');
  if (!value) {
    if (mode === 'strict') {
      throw new Error('Required flag value is empty.');
    }
    return value;
  }

  const ctx = cli.getCtx();
  const envRef: ProcessEnv = { ...process.env, ...ctx.dotenv };
  const expanded = dotenvExpand(value, envRef);

  if (expanded === undefined) {
    if (mode === 'strict') {
      throw new Error(
        `Flag value ${JSON.stringify(value)} could not be expanded: ` +
          'referenced an unset variable with no default. ' +
          "Use '${NAME:default}' to supply a fallback, or ensure NAME exists " +
          'in the resolved dotenv context.',
      );
    }
    // best-effort: keep original when fully-unresolved
    return value;
  }

  if (!expanded && mode === 'strict') {
    throw new Error(
      `Flag value ${JSON.stringify(value)} expanded to an empty string.`,
    );
  }

  return expanded;
}
```

Usage inside a plugin action:

```ts
cli
  .ns('migrate')
  .requiredOption('--table-name <string>', 'DynamoDB table name')
  .option('--schema <string>', 'optional schema name')
  .action((_args, opts) => {
    const tableName = expandFlagValue(cli, (opts as any).tableName, 'strict');
    const schema = expandFlagValue(cli, (opts as any).schema, 'best-effort');

    console.log({ tableName, schema });
  });
```

Notes:

- This pattern is docs-only; it is not shipped as a helper today, but you can copy/paste and adapt it inside your plugin package.
- `strict` vs `best-effort` is per-call, so you can require certain flags to expand cleanly while letting others be more forgiving.

##### Arrays and deep structures: `dotenvExpandAll` + `interpolateDeep`

For simple scalars, `dotenvExpand` is enough. For more complex data:

- Use `dotenvExpandAll` when you have a flat `ProcessEnv`, e.g., a small env-like map.
- Use `interpolateDeep` when you have nested objects (e.g., plugin config slices) and want to expand only string leaves while preserving non-strings and arrays.

Both are exported from the public API:

```ts
import {
  dotenvExpandAll,
  interpolateDeep,
  type ProcessEnv,
} from '@karmaniverous/get-dotenv';

const envRef: ProcessEnv = { ...process.env, ...ctx.dotenv };

const flat = dotenvExpandAll(
  { TABLE: '${TABLE_NAME}', STAGE: '$STAGE:dev' },
  {
    ref: envRef,
    progressive: true,
  },
);

const deep = interpolateDeep(
  { migrations: [{ table: '${TABLE_NAME}', region: '$AWS_REGION' }] },
  envRef,
);
```

#### CLI usage examples and quoting (portable)

Preferred (portable across shells): quote the expression so the _outer shell_ does not expand it before your plugin sees it.

```bash
# Expand from the resolved get-dotenv context inside the plugin
getdotenv aws dynamodb migrate --table-name '${TABLE_NAME}'

# Provide a fallback/default at the call site
getdotenv aws dynamodb migrate --table-name '${TABLE_NAME:my-table}'
```

Alternative (outer shell expansion): let the outer shell expand first, and pass the fully expanded value to the plugin. This is less portable, but sometimes convenient.

```bash
# POSIX shells (bash/zsh): $TABLE_NAME is expanded by the shell
getdotenv aws dynamodb migrate --table-name "$TABLE_NAME"

# PowerShell: use $env:TABLE_NAME for environment variables
getdotenv aws dynamodb migrate --table-name "$env:TABLE_NAME"
```

If you choose to rely on outer shell expansion, document the shell-specific syntax and quoting differences explicitly; otherwise, prefer the portable dotenv-style `${NAME}` syntax and expand inside the plugin action.

## Shell selection and precedence

Plugins should rely on the root shell setting unless a command itself requests a different shell:

- Root `--shell` (global) is normalized by the host to a concrete default when enabled:
  - POSIX: `/bin/bash`
  - Windows: `pwsh.exe` when it is on `PATH`, otherwise `powershell.exe`
- Rare per‑script override: if you offer a scripts table and use the object form `{ cmd, shell }`, prefer `scripts[name].shell` over the root shell for that script only. This is appropriate for CLI‑driven, arbitrary‑command plugins (cmd/batch‑like). It is uncommon elsewhere.
- Discouraged: a per‑plugin `shell` option. Use the root shell and the rare per‑script override instead.

Recommended precedence (when you support scripts):

```
scripts[name].shell (object form; when omitted, currently forces shell-off) > root bag.shell
```

## Child environment composition (required)

Always inject a normalized env into child processes:

```ts
import { buildSpawnEnv } from '@karmaniverous/get-dotenv';
const childEnv = buildSpawnEnv(process.env, ctx.dotenv);
```

Benefits:

- Windows: dedupes case‑insensitive keys, fills HOME from USERPROFILE, normalizes TMP/TEMP.
- POSIX: populates TMPDIR when a temp key is present.

## Capture and diagnostics

Honor the shared capture contract for CI‑friendly logs:

- Use `stdio: 'pipe'` when `process.env.GETDOTENV_STDIO === 'pipe'` or the merged root options bag sets `capture: true`. Otherwise, inherit stdio for live interaction.
- Optional, best practice: mirror the cmd plugin’s concise `--trace [keys...]` lines (origin: dotenv | parent | unset) with presentation‑time redaction for secret‑like keys and once‑per‑key entropy warnings. This is not a requirement but provides a consistent DX.
  - Note: with `stdio: 'pipe'`, `runCommand()` re-emits the child's buffered stdout to stdout and its stderr to stderr after the child exits. Use `runCommandResult()` when you need the buffers themselves.
- A child that never runs (missing command or cwd, timeout kill) is not an exception: `runCommand()` writes `Error: <message>` to stderr and returns 127 for ENOENT, 1 otherwise; `runCommandResult()` returns the same code with the message in `stderr`.

## Quoting and argv vs string

- Shell‑off (plain exec): prefer argv arrays (especially for `node -e/--eval` payloads) to avoid lossy re‑tokenization and keep code payloads intact.
- Shell‑on: pass a single string to the selected shell and document quoting rules:
  - POSIX and PowerShell both treat single quotes as literal and double quotes as interpolating. Recommend single quotes when users want to prevent outer-shell expansion.
  - When you hand `runCommand`/`runCommandResult` an argv array with a shell, each token is quoted by the target shell's rules (POSIX, `cmd.exe`, PowerShell), and `shell: true` means the OS default shell. Every token arrives byte for byte, empty tokens included; see [Quoting tips](../shell.md#quoting-tips) for the PowerShell and `cmd.exe` details and limits.

### Preserve Node `-e/--eval` argv under shell‑off

When executing a plain `node -e` snippet without a shell, preserve the argv array so code payloads remain intact across platforms (especially Windows/PowerShell). The host exports a small helper for this:

```ts
import { maybePreserveNodeEvalArgv } from '@karmaniverous/get-dotenv/cliHost';

// args = ['node', '-e', 'console.log("ok")', ...]
const argv = maybePreserveNodeEvalArgv(args);
// pass argv directly to execa(...)
```

## Scripts, params and placeholders

The host exports what the shipped `cmd`, `batch` and `aws` use, from `@karmaniverous/get-dotenv/cliHost`:

- `resolveScript(scripts, input)` looks a command up: the whole input first (as `resolveCommand` does), then the first word of a script that declares `params`, whose remaining words bind to those params. It returns `{ script, params }` or `{ command }`, and throws `ScriptUsageError` (with `script` and `usage`) when the argument count is wrong. `resolveCommand` and `resolveShell` are unchanged and still look up the whole input only.
- `renderCommand(command, data, shell)` replaces the placeholders, given `{ pkg, env, params }`. `pkg` may be a function, called only when the command uses `{{pkg.…}}`. A string with a shell is rendered with that shell's quoting rules and stays a string. Argv, or a string with the shell off, comes back as argv with each value as one argument. It throws `RenderError` (with `placeholder`), whose message names the command as written and the placeholder, never the value.
- `runCommand` and `runCommandResult` take `verbatimArgs: true`, which passes shell-off argv as given. Without it, each argument loses matching outer quotes, which would change a rendered value.

Render only commands your users type or configure. Commands your plugin builds itself (a tool call with argv from flags) need no rendering: pass them to `runCommand` as they are.

The renderer follows each shell's quoting, not every piece of its syntax. Commands that evaluate their arguments (`eval`, `bash -c`, `Invoke-Expression` and the like) evaluate a value put in them, so document that for your users as you would for `$VAR`.

## Double‑expansion and safety

- Config strings are already interpolated once by the host. Do not re‑expand them in your plugin. If you need a late expansion step, do it exactly once and document it.
- Prefer env injection over in‑line secrets in command text to avoid leaking secrets via logs or process lists.

## Minimal patterns

### Tool‑invocation (no scripts)

```ts
import { buildSpawnEnv } from '@karmaniverous/get-dotenv';
import {
  definePlugin,
  readMergedOptions,
  runCommand,
  shouldCapture,
} from '@karmaniverous/get-dotenv/cliHost';

export const dockerPlugin = () =>
  definePlugin({
    ns: 'docker',
    setup(cli) {
      cli.argument('[args...]').action(async (args, _opts, thisCommand) => {
        const bag = readMergedOptions(thisCommand);
        const ctx = cli.getCtx();
        const env = buildSpawnEnv(process.env, ctx.dotenv);

        // Choose shell behavior: explicit false (plain), or inherit the normalized root shell
        const shell = bag.shell ?? false;
        const capture = shouldCapture(bag.capture);

        // Shell-off: prefer argv arrays to preserve payloads
        const argv = [
          'docker',
          ...(Array.isArray(args) ? args.map(String) : []),
        ];
        const commandArg = shell === false ? argv : argv.join(' ');

        await runCommand(commandArg, shell === false ? false : shell, {
          env,
          stdio: capture ? 'pipe' : 'inherit',
        });
      });
    },
  });
```

Notes:

- Use `shell: false` for simpler, safer argv flows; flip to the root shell only when you need shell parsing.
- Build `env` with `buildSpawnEnv`.
- Honor capture for CI determinism.

### CLI‑driven (scripts optional, rare per‑script override)

The shipped `cmd` and `batch` follow this pattern: look the input up with `resolveScript`, render it with `renderCommand`, and spawn it with `verbatimArgs` so rendered values arrive as is.

```ts
import { readFileSync } from 'node:fs';

import { buildSpawnEnv } from '@karmaniverous/get-dotenv';
import {
  definePlugin,
  readMergedOptions,
  renderCommand,
  RenderError,
  resolveScript,
  runCommand,
  ScriptUsageError,
  type ScriptsTable,
  shouldCapture,
} from '@karmaniverous/get-dotenv/cliHost';

export const runPlugin = () => {
  const plugin = definePlugin({
    ns: 'run',
    setup(cli) {
      cli
        .argument('[command...]')
        .action(async (commandParts: string[], _opts, thisCommand) => {
          const bag = readMergedOptions(thisCommand);
          const ctx = cli.getCtx();
          const env = buildSpawnEnv(process.env, ctx.dotenv);
          if (commandParts.length === 0) {
            console.log('Provide a script name or a raw command');
            return;
          }
          // Plugin-scoped scripts (rare), else the root table.
          const { scripts: pluginScripts } = plugin.readConfig<{
            scripts?: ScriptsTable;
          }>(cli);
          const scripts = pluginScripts ?? bag.scripts;

          try {
            // A script (with its bound params) or the typed command.
            const found = resolveScript(scripts, commandParts);
            const command =
              'command' in found
                ? found.command
                : typeof found.script === 'string'
                  ? found.script
                  : found.script.cmd;
            // Per-script shell (object form, off when omitted) > root shell.
            const shell =
              'script' in found && typeof found.script === 'object'
                ? (found.script.shell ?? false)
                : (bag.shell ?? false);
            const params = 'params' in found ? found.params : {};

            const rendered = renderCommand(
              command,
              {
                // Read only when the command uses {{pkg.…}}.
                pkg: () =>
                  JSON.parse(readFileSync('package.json', 'utf8')) as Record<
                    string,
                    unknown
                  >,
                env,
                params,
              },
              shell,
            );
            process.exitCode = await runCommand(rendered, shell, {
              env,
              stdio: shouldCapture(bag.capture) ? 'pipe' : 'inherit',
              // Rendered values arrive as is, outer quotes included.
              verbatimArgs: true,
            });
          } catch (e) {
            if (e instanceof ScriptUsageError || e instanceof RenderError) {
              console.error(e.message);
              process.exitCode = 1;
              return;
            }
            throw e;
          }
        });
    },
  });
  return plugin;
};
```

Notes:

- Commands typed at the CLI may be a script name (with its arguments, when it declares `params`) or a raw command. See [Scripts, params and placeholders](../scripts.md) for the lookup and render rules.
- With a shell, this example renders typed positionals as argv, so `runCommand` quotes each one for the shell (as `batch` does). The shipped `cmd` instead joins them with spaces into one string first, so the shell reads them as written (`$HOME`, pipes). Join `commandParts` when you want `cmd`'s behaviour.
- Prefer plugin‑scoped `plugins.<mount-path>.scripts` for clarity; fall back to root scripts when it’s helpful. Validate a plugin's own table with the exported `scriptsTableSchema` (see [Config](./config.md)).
- Rarely, the object form `{ cmd, shell }` lets a single script request a different shell; it runs with the shell off when `shell` is omitted. A string script uses the root shell.
- `pkg` here is the current directory's `package.json`. The shipped plugins read the nearest one at or above the run directory, and only when the command uses `{{pkg.…}}`.
- With `verbatimArgs: true` and the shell off, the arguments a user typed keep any outer quotes. The shipped plugins strip matching outer quotes from each typed argument after the first, repeatedly (call `stripOne` until the argument stops changing), before rendering, as `runCommand` does without `verbatimArgs`. That keeps the 8.2.1 behaviour for typed input.
- Usage and render errors name the script or placeholder, never a value; print the message and exit 1 with nothing run.

See also:

- [Shell Execution Behavior](../shell.md)
- [Diagnostics](./diagnostics.md)

## TypeScript notes

- A helper `defineScripts<TShell>()(table)` is available when you want to preserve concrete shell types through your scripts table (useful for rare per‑script overrides).
- Env overlay/expansion utilities accept readonly record inputs, so you can pass `as const` objects where it improves inference without extra casts.
