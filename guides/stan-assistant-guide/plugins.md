---
title: 'Shipped Plugins'
---

# Shipped Plugins: what to know

- `cmd`: executes a command under ctx; provides parent alias `-c, --cmd <command...>`, which runs the cmd action itself (same bag, scripts, afterResolve scoping and exit codes); the alias plus positional `cmd` arguments is a usage error (exit 1). Scripts take positional `params`, and every command `cmd`, `batch` (per directory) and the `aws` forward run renders `{{pkg.…}}`, `{{env.…}}` and `{{params.…}}` first; usage and render errors exit 1 with nothing run.
- `batch`: discovers directories by globs and runs a command sequentially (stopping at the first failure, whose exit code it exits with) or in parallel; honors `--list` and `--ignore-errors`.
- `aws`: establishes a session when an `aws` command (or child) is invoked (once per invocation, with the `aws` flags applied; aws child commands keep it), writes AWS env vars to `process.env`; publishes minimal metadata under `ctx.plugins.aws`; supports `strategy: none`. Does not fire on sibling commands; a sibling gets the session with `ensureAwsSession(cli, overrides?, { refresh?, prefer?: 'profile' })` (finds the aws plugin by identity, returns `{ context, env }`, or `undefined` with no aws mounted or while help is rendered; resolves once per invocation). A forward (`aws -- <args>`) passes the dotenv values and `getDotenvCliOptions`, with the session's `AWS_*` entries over them.
- `init`: scaffolds config files and a CLI skeleton; collision handling supports overwrite/example/skip plus CI heuristics.

## Plugin Configuration Keys

- **aws** (`plugins.aws`): `profile`, `region`, `defaultRegion`, `strategy` ("cli-export"|"none"), `loginOnDemand` (boolean; skipped without a TTY or with `CI` set), `profileKey`, `profileFallbackKey`, `regionKey`.
- **batch** (`plugins.batch`): `rootPath`, `globs`, `pkgCwd`, `shell`, `scripts`.
- **cmd** (`plugins.cmd`): `expand` (boolean; parent alias expansion).
- **init** (`plugins.init`): None (flag-driven).

## Interop contracts

### Nested composition

Compose child plugins under `awsPlugin()` if they need AWS auth.

```ts
compose: (p) => p.use(awsPlugin().use(secretsPlugin())),
```

### Stable `ctx.plugins.*` shapes

- `ctx.plugins.aws`: `{ profile?, region? }`. Credentials are NOT mirrored here (use `process.env`).
- Other plugins do not currently publish stable `ctx.plugins` entries.

### Logger Contract

The host validates `options.logger` during resolution. `ctx.optionsResolved.logger` (and `bag.logger`) is guaranteed to implement:

- `debug`, `info`, `warn`, `error`.
- `.log()` is NOT required (do not rely on it).

Use `assertLogger(unknown)` from package root if you need to validate a logger manually.

### Dotenv editor “winner path”

If your plugin edits dotenv files, prefer `editDotenvFile(...)` with default reverse search order. Avoid writing to all paths unless explicitly requested.

### AWS X-Ray SDK

Guard import of X-Ray SDKs; only enable when `AWS_XRAY_DAEMON_ADDRESS` is set or explicitly requested.
