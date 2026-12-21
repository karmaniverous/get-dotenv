/**
 * #103: the shared script schema (root config, CLI options bag, batch plugin
 * scripts): `params` names, duplicates, and unknown keys dropped.
 */
import fs from 'node:fs';

import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';

import type { ScriptDef } from '@/src/cliHost/types';
import { batchPluginConfigSchema } from '@/src/plugins/batch/types';

import { getDotenvCliOptionsSchemaRaw } from './getDotenvCliOptions';
import { getDotenvConfigSchemaRaw } from './getDotenvConfig';
import {
  type scriptDefSchema,
  scriptParamsSchema,
  scriptsTableSchema,
} from './scripts';

const issues = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) =>
  (result.error?.issues ?? []).map(
    (i) => `${i.path.map(String).join('.')}: ${i.message}`,
  );

describe('scriptParamsSchema', () => {
  it.each([['a'], ['_x'], ['target', 'tag_2'], ['A9']])(
    'accepts %j',
    (...names) => {
      expect(scriptParamsSchema.parse(names)).toEqual(names);
    },
  );

  it.each(['1x', 'a-b', '', 'a b', 'é'])('rejects the name %j', (name) => {
    const res = scriptParamsSchema.safeParse([name]);
    expect(res.success).toBe(false);
    expect(issues(res)[0]).toContain(`param name ${JSON.stringify(name)}`);
  });

  it('rejects a name declared twice, at its second place', () => {
    expect(issues(scriptParamsSchema.safeParse(['a', 'b', 'a']))).toEqual([
      '2: param name "a" is declared more than once',
    ]);
  });
});

describe('scripts tables', () => {
  const bad = { deploy: { cmd: 'git push', params: ['1x', 'b', 'b'] } };

  it.each([
    ['root config', getDotenvConfigSchemaRaw, { scripts: bad }, 'scripts.'],
    [
      'CLI options bag',
      getDotenvCliOptionsSchemaRaw,
      { scripts: bad },
      'scripts.',
    ],
    [
      'batch plugin config',
      batchPluginConfigSchema,
      { scripts: bad },
      'scripts.',
    ],
    ['bare table', scriptsTableSchema, bad, ''],
  ] as const)('%s names the script in each error', (_, schema, input, at) => {
    expect(issues(schema.safeParse(input))).toEqual([
      `${at}deploy.params.0: param name "1x" must match ^[A-Za-z_][A-Za-z0-9_]*$`,
      `${at}deploy.params.2: param name "b" is declared more than once`,
    ]);
  });

  it('keeps params and drops unknown keys, so 8.2.1 configs still load', () => {
    const table = {
      plain: 'echo hi',
      obj: { cmd: 'git status', shell: true, description: 'kept out' },
      deploy: { cmd: 'git push {{params.target}}', params: ['target'] },
    };
    const expected = {
      plain: 'echo hi',
      obj: { cmd: 'git status', shell: true },
      deploy: { cmd: 'git push {{params.target}}', params: ['target'] },
    };
    expect(getDotenvConfigSchemaRaw.parse({ scripts: table }).scripts).toEqual(
      expected,
    );
    expect(batchPluginConfigSchema.parse({ scripts: table }).scripts).toEqual(
      expected,
    );
  });

  it.each([1, null, { shell: true }, { cmd: 'x', shell: 1 }])(
    'refuses the entry %j, saying what a script is',
    (entry) => {
      const messages = issues(scriptsTableSchema.safeParse({ a: entry }));
      expect(messages.length).toBeGreaterThan(0);
      for (const m of messages) expect(m).toMatch(/^a(\.|:)/);
    },
  );

  const loadSites = [
    ['root config', getDotenvConfigSchemaRaw, 'scripts.'],
    ['CLI options bag', getDotenvCliOptionsSchemaRaw, 'scripts.'],
    ['batch plugin config', batchPluginConfigSchema, 'scripts.'],
  ] as const;

  it.each(
    ['deploy prod', 'tab\tname', 'trailing ', '', 'a\u00A0b', 'a\u3000b'].map(
      (name) => [name] as const,
    ),
  )('refuses the script name %j, quoting it', (name) => {
    expect(
      issues(scriptsTableSchema.safeParse({ [name]: 'x', ok: 'y' })),
    ).toEqual([
      `${name}: script name ${JSON.stringify(name)}: a script name is one word, with no spaces`,
    ]);
  });

  it.each(loadSites)('the %s refuses a spaced script name', (_, schema, at) => {
    expect(issues(schema.safeParse({ scripts: { 'a b': 'x' } }))).toEqual([
      `${at}a b: script name "a b": a script name is one word, with no spaces`,
    ]);
  });

  it('a table that is not an object gets the default message', () => {
    expect(issues(scriptsTableSchema.safeParse('x'))).toEqual([
      ': Invalid input: expected record, received string',
    ]);
  });

  it('rootOptionDefaults refuses a spaced script name', () => {
    expect(
      issues(
        getDotenvConfigSchemaRaw.safeParse({
          rootOptionDefaults: { scripts: { 'a b': 'x' } },
        }),
      ),
    ).toEqual([
      'rootOptionDefaults.scripts.a b: script name "a b": a script name is one word, with no spaces',
    ]);
  });

  it('the generated JSON schema refuses a script name with spaces', () => {
    const json = JSON.parse(
      fs.readFileSync('schema/getdotenv.config.schema.json', 'utf-8'),
    ) as { properties: { scripts: { propertyNames: { pattern: string } } } };
    expect(json.properties.scripts.propertyNames.pattern).toBe('^\\S+$');
  });

  it('names the script shape for an entry that is not close to either form', () => {
    expect(issues(scriptsTableSchema.safeParse({ a: 1 }))).toEqual([
      'a: a script is a command string or an object { cmd, shell?, params? }',
    ]);
  });

  it('ScriptDef matches the object schema', () => {
    expectTypeOf<ScriptDef>().toEqualTypeOf<z.infer<typeof scriptDefSchema>>();
  });

  it('the generated JSON schema lets a script object carry other keys', () => {
    const json = JSON.parse(
      fs.readFileSync('schema/getdotenv.config.schema.json', 'utf-8'),
    ) as {
      properties: {
        scripts: { additionalProperties: { anyOf: Record<string, unknown>[] } };
      };
    };
    const [, object] = json.properties.scripts.additionalProperties.anyOf;
    expect(object).toMatchObject({
      required: ['cmd'],
      properties: { params: { type: 'array', uniqueItems: true } },
    });
    expect(object).not.toHaveProperty('additionalProperties');
  });
});
