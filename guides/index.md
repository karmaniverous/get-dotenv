---
title: Guides
children:
  - ./getting-started.md
  - ./whats-new-8.3.md
  - ./migrating-to-8.md
  - ./qualified-options.md
  - ./cascade.md
  - ./dotenv-editor.md
  - ./provenance.md
  - ./scripts.md
  - ./shell.md
  - ./config.md
  - ./authoring/index.md
  - ./shipped/index.md
  - ./stan-assistant-guide/index.md
---

# Guides

This section collects practical guides for using `get-dotenv`. Start here:

- [Getting Started](./getting-started.md) - Fast on‑ramps for CLI, programmatic API, embedding, and scaffolding.
- [What's new in 8.3](./whats-new-8.3.md) - Script params and `{{pkg.…}}`, `{{env.…}}` and `{{params.…}}` placeholders, and what to check before upgrading.
- [Migrating to 8.0](./migrating-to-8.md) - Every breaking and behaviour change from 7.x, and what to do about it, for users and plugin authors.
- [Qualified options](./qualified-options.md) - Give any command's option anywhere on the command line (`--vc-aws-profile dev`), e.g. at the end of an npm script.
- [Cascade and precedence](./cascade.md) - How variables load and merge across paths and public/private/env axes.
- [Dotenv editor](./dotenv-editor.md) - Format-preserving dotenv edits and deterministic target selection across `paths`.
- [Provenance & Auditing](./provenance.md) - Trace the origin of environment variables (files, config, dynamic) for debugging and auditing.
- [Scripts, params and placeholders](./scripts.md) - Scripts that take arguments, and the `{{pkg.…}}`, `{{env.…}}` and `{{params.…}}` placeholders in any command get-dotenv runs.
- [Shell execution behavior](./shell.md) - How commands run cross‑platform; quoting rules, default shells, and capture tips.
- [Config files and overlays](./config.md) - Author JSON/YAML/JS/TS config and apply privacy/source overlays (always‑on).
- [Authoring Plugins](./authoring/index.md) - Compose CLIs with once‑per‑invoke dotenv context and plugin lifecycles.
- [Shipped Plugins](./shipped/index.md) - The get‑dotenv host ships a small set of plugins that cover needs.
- [STAN assistant guide](./stan-assistant-guide/index.md) - Compact, comprehensive reference for `get-dotenv` APIs, concepts, and usage patterns, targeted at STAN assistants.
