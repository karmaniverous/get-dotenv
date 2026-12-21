/**
 * @packageDocumentation
 * Public surface of the get-dotenv CLI host. Re-exports the host class,
 * plugin contracts, execution helpers, and strongly-typed utilities used to
 * compose plugin-based CLIs.
 */

export type {
  DefineSpec,
  GetDotenvCliPlugin,
  GetDotenvCliPublic,
  InferPluginConfig,
  NsOptions,
  PluginChildEntry,
  PluginNamespaceOverride,
  PluginWithInstanceHelpers,
  ResolveAndLoadOptions,
} from './contracts';
export { definePlugin } from './definePlugin';
export { ensureForce } from './ensureForce';
export type { RunCommandOptions, RunCommandResultOptions } from './exec';
export { runCommand, runCommandResult, shouldCapture } from './exec';
export { GetDotenvCli } from './GetDotenvCli';
export {
  baseGetDotenvCliOptions,
  type GetDotenvCliOptions,
  type Scripts,
} from './GetDotenvCliOptions';
export { getRootCommand } from './getRootCommand';
export { groupPlugins, type GroupPluginsOptions } from './groupPlugins';
export { type ResolvedHelpConfig, toHelpConfig } from './helpConfig';
export { describeConfigKeyListDefaults, describeDefault } from './helpUtils';
export {
  composeNestedEnv,
  maybePreserveNodeEvalArgv,
  stripOne,
} from './invoke';
export type { PluginFlattenedEntry } from './paths';
export { normalizeArgv, NormalizeArgvError, terminatorName } from './qualified';
export { readMergedOptions } from './readMergedOptions';
export { type RenderData, RenderError } from './render/placeholders';
export { renderCommand } from './render/renderCommand';
export { resolveCommand, resolveShell } from './resolve';
export {
  resolveCliOptions,
  type ResolveCliOptionsResult,
} from './resolveCliOptions';
export {
  type ResolvedScript,
  resolveScript,
  ScriptUsageError,
} from './resolveScript';
export { buildSpawnEnv } from './spawnEnv';
export type { ScriptsTable } from './types';
export {
  type BrandOptions,
  defineScripts,
  type GetDotenvCliCtx,
  type GetDotenvCliHostOptions,
  type RootOptionsShape,
  type ScriptDef,
} from './types';
export {
  scriptDefSchema,
  scriptParamNamePattern,
  scriptParamsSchema,
  scriptSchema,
  scriptsTableSchema,
} from '@/src/schema/scripts';
