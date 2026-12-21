---
title: aws
---

# Shipped Plugins: aws

The aws plugin establishes an AWS session when an `aws` command (or any child of `aws`) is invoked, writes the resolved region and credentials to `process.env`, and publishes a minimal, non‑sensitive breadcrumb under `ctx.plugins.aws` for downstream consumers. It also provides a small `aws` subcommand for session establishment and optional forwarding to the AWS CLI.

> **Scoping**: The aws plugin's `afterResolve` hook only fires when the invoked command is `aws` or a descendant of `aws`. If a sibling plugin (e.g., `cmd`) is invoked, the aws plugin does not resolve credentials or write to `process.env`. This prevents unwanted side effects (such as SSO login prompts) on unrelated commands. A sibling that needs the session asks for it with [`ensureAwsSession`](#sessions-for-sibling-plugins).

> **Peer dependency**: The aws plugin requires `@aws-sdk/client-sts` at runtime. It is listed as an optional peer dependency of `@karmaniverous/get-dotenv` — install it alongside the package when using this plugin:
>
> ```bash
> npm i @aws-sdk/client-sts
> ```

This plugin is intended to be the parent for child plugins that need AWS auth. Compose your child plugin under `awsPlugin()` so that ordering and context are guaranteed: the aws parent resolves profile/region/credentials first; the child runs afterward and can safely use the AWS SDK (v3) with the environment already in place.

At a glance:

- Resolution precedence (profile/region/credentials)
- Always‑on env writes (region + credentials)
- Minimal metadata mirrored under `ctx.plugins.aws` (e.g., `{ profile?, region? }`)
- A simple `aws` subcommand to resolve a session and optionally forward to the AWS CLI

## How it works (high level)

The following resolution logic runs once per invocation, only when the invoked command is within the `aws` subtree (see scoping note above), always with the `aws` flags applied (flags beat config): for `aws <flags> <child>` the `aws` command's `preSubcommand` hook establishes the session before the child runs, and the later `afterResolve` hook and the child keep it; otherwise the `afterResolve` hook establishes it and the `aws` action reuses it. So `mycli aws --profile dev whoami` runs `whoami` with the `dev` session, never a second one re-resolved from config or dotenv.

- Profile resolve:
  - From the `--profile` flag → config (`plugins.aws.profile`) → dotenv (`AWS_LOCAL_PROFILE`) → dotenv fallback (`AWS_PROFILE`) → undefined.
- Region resolve:
  - From the `--region` flag → config (`plugins.aws.region`) → dotenv (`AWS_REGION`) → `aws configure get region --profile <profile>` (best‑effort) → `plugins.aws.defaultRegion`.
- Credentials resolve (strategy: `cli-export` default):
  - If a profile is selected (from flags/config/dotenv), it wins over ambient env credentials: the plugin resolves credentials for that profile via the AWS CLI (`aws configure export-credentials`, with optional SSO login-on-demand) and then applies them to `process.env`.
  - If no profile is selected, the plugin falls back to ambient credentials from `process.env` (`AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` + optional `AWS_SESSION_TOKEN`) when present.
  - Export-credentials formats: the plugin tries `aws configure export-credentials --format process` first, then one platform format (`--format powershell` on Windows, `--format env` elsewhere), then the AWS CLI default output. The parser reads JSON and POSIX, PowerShell, windows-cmd and env-no-export lines.
  - If export fails and the profile looks like SSO and `loginOnDemand` is true, the plugin runs `aws sso login --profile <profile>` once and retries export. It does so only in an interactive run: stdin is a TTY and `CI` is unset (or empty, `0` or `false`). Otherwise it writes a one-line note to stderr naming the profile and goes on to the static fallback, because the login would wait for a terminal nobody can answer.
  - As a last resort, it falls back to `aws configure get aws_access_key_id`, `aws_secret_access_key`, and optional `aws_session_token`.
  - The AWS CLI probes share a 9-second budget (each call at most 3 seconds), so a slow or blocked profile cannot stall the command. The interactive `aws sso login` is not counted: after it, the export retry, the static fallback and the region lookup get a fresh budget.
- Effects:
  - Writes `AWS_REGION` and (when unset) `AWS_DEFAULT_REGION` into `process.env`.
  - Ensures mutually exclusive AWS credential sources in `process.env`:
    - When using static/exported credentials: clears `AWS_PROFILE` / `AWS_DEFAULT_PROFILE` / `AWS_SDK_LOAD_CONFIG`.
    - When using a profile (SSO): clears static credential vars (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`) and sets `AWS_PROFILE` / `AWS_DEFAULT_PROFILE` / `AWS_SDK_LOAD_CONFIG=1`.
  - When credentials are resolved, writes `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and optional `AWS_SESSION_TOKEN` to `process.env`.
  - Mirrors non‑sensitive metadata only (`{ profile?, region? }`) under `ctx.plugins.aws`.
  - Child plugins can rely on `process.env` for AWS SDK default providers and can read profile/region via `ctx.plugins.aws`.

## Options and flags

You can configure the aws plugin via getdotenv config (JSON/YAML/JS/TS) and/or via the `aws` subcommand flags. Config is recommended for defaults; flags are useful per‑run.

Config keys (under `plugins.aws`):

- `profile?: string` — preferred AWS profile
- `region?: string` — preferred region
- `defaultRegion?: string` — fallback region when none can be detected
- `profileKey?: string` — dotenv/config key for local profile (default: `"AWS_LOCAL_PROFILE"`)
- `profileFallbackKey?: string` — fallback dotenv/config key for profile (default: `"AWS_PROFILE"`)
- `regionKey?: string` — dotenv/config key for region (default: `"AWS_REGION"`)
- `strategy?: "cli-export" | "none"` — credential acquisition strategy (default `"cli-export"`). Use `"none"` to skip credential resolution; region resolution still applies.
- `loginOnDemand?: boolean` — attempt `aws sso login` once when export fails for SSO profiles (default `false`); skipped when stdin is not a TTY or `CI` is set

Subcommand flags (map directly to config for effective defaults):

- `--login-on-demand` / `--no-login-on-demand` — enable/disable SSO login retry
- `--profile <string>` — override profile
- `--region <string>` — override region
- `--default-region <string>` — override fallback region
- `--strategy <string>` — `cli-export` | `none`
- `--profile-key <string>` — override config key name for profile (`AWS_LOCAL_PROFILE` by default)
- `--profile-fallback-key <string>` — override fallback key (`AWS_PROFILE` by default)
- `--region-key <string>` — override config key name for region (`AWS_REGION` by default)

Note on capture: The shipped host treats `--capture` (or `GETDOTENV_STDIO=pipe`) as a global behavior. The aws subcommand honors it when forwarding to the AWS CLI and in child processes; when piped, the executor re-emits the buffered stdout to stdout and stderr to stderr after the child exits.

## Config examples

JSON:

```json
{
  "plugins": {
    "aws": {
      "profile": "dev",
      "region": "us-east-1",
      "defaultRegion": "us-east-1",
      "strategy": "cli-export",
      "loginOnDemand": true
    }
  }
}
```

YAML:

```yaml
plugins:
  aws:
    profile: dev
    region: us-east-1
    defaultRegion: us-east-1
    strategy: cli-export
    loginOnDemand: true
```

JS/TS (dynamic allowed): Same keys as above; you can also compute values at runtime.

## Authoring child plugins (recommended pattern)

Compose your plugin as a child of the aws plugin so that auth is established first. Your plugin should:

- Read region/profile from `ctx.plugins.aws` (non‑sensitive metadata).
- Use AWS SDK v3 (or any AWS client) that respects `process.env` for credentials.
- Avoid duplicating profile/credential logic. Let the aws parent resolve and publish.

### Example: whoami child plugin (STS GetCallerIdentity)

Install the AWS SDK client:

```bash
npm i @aws-sdk/client-sts
```

Author the child plugin:

```ts
import { definePlugin } from '@karmaniverous/get-dotenv/cliHost';
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';

export const whoamiPlugin = () =>
  definePlugin({
    ns: 'whoami',
    setup(cli) {
      cli
        .description('Print AWS caller identity (uses parent aws session)')
        .action(async () => {
          // The AWS SDK default providers will read credentials from process.env,
          // which the aws parent has already populated.
          const client = new STSClient();
          const result = await client.send(new GetCallerIdentityCommand());
          console.log(JSON.stringify(result, null, 2));
        });
    },
  });
```

Wire the child under the aws parent:

```ts
#!/usr/bin/env node
import { createCli } from '@karmaniverous/get-dotenv/cli';
import { awsPlugin } from '@karmaniverous/get-dotenv/plugins';
import { whoamiPlugin } from './plugins/aws-whoami';

const run = createCli({
  alias: 'mycli',
  importMetaUrl: import.meta.url,
  compose: (p) => p.use(awsPlugin().use(whoamiPlugin())),
});

await run();
```

Usage:

```bash
# Establish session and then print identity
mycli aws --login-on-demand whoami
```

Notes:

- Composition (`awsPlugin().use(whoamiPlugin())`) guarantees that the aws parent resolves profile/region/credentials before the child runs.
- The child plugin does not need to manage profile/credential logic. The default AWS SDK providers will use environment variables populated by the aws parent.
- For diagnostics without altering behavior, run with `--capture` or set `GETDOTENV_STDIO=pipe` to buffer outputs deterministically in CI.

## Sessions for sibling plugins

A plugin mounted _beside_ `aws` (not under it) gets no session from the aws hooks. When its command starts AWS-dependent processes, it asks for the session itself:

```ts
import { definePlugin } from '@karmaniverous/get-dotenv/cliHost';
import { ensureAwsSession } from '@karmaniverous/get-dotenv/plugins/aws';

export const devPlugin = () =>
  definePlugin({
    ns: 'dev',
    setup(cli) {
      cli.action(async () => {
        const session = await ensureAwsSession(cli);
        if (!session) return; // no aws plugin mounted
        // session.context.credentials is absent for a profile-based session,
        // with strategy 'none', or when none were found.
        // process.env already carries the session; for an explicit spawn env,
        // layer session.env (keys it removes are undefined) over yours.
      });
    },
  });
```

- `ensureAwsSession(cli, options?)` takes any command of the host (a mount, or `thisCommand` in an action). It finds the host's `aws` plugin by identity, so a mount renamed with `.use(awsPlugin(), { ns })` works. With no `aws` plugin mounted it returns `undefined`. A host that mounts two `awsPlugin()` instances gets the one set up last.
- It resolves with the `plugins.aws` config, `options.overrides` over it (for example `ensureAwsSession(cli, { overrides: { strategy: 'none' } })` for the region only).
- It establishes the session once per invocation and applies it to `process.env` and `ctx.plugins.aws` exactly as the `aws` command does. If the aws hooks (an `aws …` command path) or an earlier call already established it, that session is returned and `overrides` are not applied, unless you pass `refresh: true`.
- It never throws for missing credentials: `context.credentials` is then absent (as it is for a profile-based session, where the SDK reads `AWS_PROFILE`).
- It returns `{ context, env }`: the resolved `AwsContext` (`profile`, `region`, `credentials`) and the entries the session sets or removes (`awsSessionEnv`, also exported).

Call it from an action, an `afterResolve` hook or a `preSubcommand` hook. When the parse in progress renders help (`<cli> dev -h`, or `<cli> dev <child> -h` reaching a `preSubcommand` hook), it returns `undefined` and resolves nothing.

Long-running children (a dev server, `serverless offline`) outlive exported role credentials. Two options cover the ways to handle that:

- `ensureAwsSession(cli, { refresh: true })` resolves the session again even though the invocation has one, applies it to `process.env` and keeps it as the invocation's session. Call it before restarting the child. The refresh resolves from the session's own inputs (the config, the invocation's `aws` flags, and the overrides of the call that established it or of earlier refreshes; a plain call made after the session exists drops its overrides) with `overrides` over them, starting from the environment as it was before the session. Those overrides stick: an establishing call's `{ strategy: 'none' }` also applies to later refreshes unless you override it again. While the refresh runs, which can include an `aws sso login`, `process.env` holds the pre-session values; refresh between children, not while other code in the process reads the session.
- `ensureAwsSession(cli, { prefer: 'profile' })` returns, when the session has a profile, a profile-mode `env`: `AWS_PROFILE`, `AWS_DEFAULT_PROFILE` and `AWS_SDK_LOAD_CONFIG=1`, with the static keys removed. A child given that env refreshes its credentials from the profile (the SSO cache) itself. `process.env` and `context` are unchanged, and without a profile `env` is the credentials env as usual.

## Session‑only and AWS CLI forwarding

The `aws` subcommand establishes the session and can optionally forward to the AWS CLI:

- Session only:

```bash
mycli aws --profile dev --region us-east-1
```

Writes region and credentials to `process.env`, mirrors `{ profile, region }` to `ctx.plugins.aws`, then exits.

- Forward to AWS CLI:

```bash
mycli aws -- sts get-caller-identity
```

Tokens after `--` are forwarded to `aws …`. The subprocess runs with `process.env`, then the dotenv values and `getDotenvCliOptions` (the merged options bag, as for every spawn path), then the session's `AWS_*` entries on top: the session's region and credentials win over dotenv `AWS_*` keys, and a dotenv `AWS_PROFILE` or static key the session cleared does not come back. It honors capture (`--capture` or `GETDOTENV_STDIO=pipe`).

### Placeholders

The forwarded tokens can use `{{pkg.…}}` and `{{env.…}}` (see [Scripts, params and placeholders](../scripts.md)). Each token is one argument, so a value goes in as is:

```bash
mycli aws -- s3 ls 's3://{{env.BUCKET}}/{{pkg.name}}/'
```

`{{env.…}}` reads the environment as it was before the session: the session's own `AWS_*` values are never rendered into the command, while the AWS CLI still gets them. So `{{env.AWS_SECRET_ACCESS_KEY}}` renders the value from before the session (your shell's or the dotenv one), or fails with a render error when there was none. A render error exits 1 and the forwarded command doesn't run; the session, and any AWS CLI calls it needs, has already been set up by then.

The plugin's own AWS CLI calls (`aws configure …`, `aws sso login`) are not rendered.

## Security & behavior notes

- The plugin writes standard AWS environment variables (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, optional `AWS_SESSION_TOKEN`) to `process.env` for this process only. It also ensures `AWS_REGION` is set and synchronizes `AWS_DEFAULT_REGION` when missing.
- Only non‑sensitive metadata is mirrored under `ctx.plugins.aws`. Credentials are not mirrored there.
- With `strategy: "none"`, credential resolution is skipped; region resolution still applies. This can be useful when credentials arrive via other means (e.g., container IMDS or an external provider), but you still want normalized region handling.
