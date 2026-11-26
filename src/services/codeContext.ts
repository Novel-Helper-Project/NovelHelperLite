import { shallowRef } from 'vue';
export const codeContextKeys = shallowRef<Record<string, unknown>>({});
export function setCodeContext(key: string, value: unknown) {
  const next = { ...codeContextKeys.value };
  if (value === undefined) delete next[key];
  else
    Object.defineProperty(next, key, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  codeContextKeys.value = next;
}
