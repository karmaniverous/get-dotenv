/**
 * Internal plain-object deep merge shared by `defaultsDeep` and
 * `extendGetDotenvConfig` (#98). Not part of the public `util` barrel.
 */
import { isObject } from 'radash';

/**
 * Whether `value` is a plain object that the merge descends into (not an
 * array).
 *
 * @param value - The value to test.
 * @returns Whether it is.
 *
 * @internal
 */
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  isObject(value) && !Array.isArray(value);

/**
 * Deep-merge `source` into `target`, `source` winning. Plain objects merge
 * key by key into copies (neither input's nested objects are mutated);
 * arrays and other values replace. An `undefined` value in `source` never
 * overwrites a value in `target`.
 *
 * @param target - The object written to (returned).
 * @param source - The layer merged in.
 * @param keepUndefinedKeys - When true, a key whose `source` value is
 *   `undefined` is still created in `target` (as `undefined`) if `target`
 *   lacks it, so keys present with an `undefined` value survive the merge
 *   (#98). When false, such keys are skipped.
 * @returns `target`.
 *
 * @internal
 */
export const mergeInto = (
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  keepUndefinedKeys: boolean,
): Record<string, unknown> => {
  for (const [key, sVal] of Object.entries(source)) {
    if (sVal === undefined) {
      // Never overwrite with undefined; optionally keep the key itself.
      if (keepUndefinedKeys && !Object.hasOwn(target, key))
        target[key] = undefined;
      continue;
    }
    const tVal = target[key];
    if (isPlainObject(tVal) && isPlainObject(sVal)) {
      target[key] = mergeInto({ ...tVal }, sVal, keepUndefinedKeys);
    } else if (isPlainObject(sVal)) {
      target[key] = mergeInto({}, sVal, keepUndefinedKeys);
    } else {
      target[key] = sVal;
    }
  }
  return target;
};
