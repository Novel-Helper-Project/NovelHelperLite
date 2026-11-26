import { describe, expect, it } from 'vitest';
import {
  applyPortableTextEdits,
  createPortableJson5LanguageService,
  JSON5_LANGUAGE_CONFIGURATION,
  JSON5_LANGUAGE_ID,
  JSON5_MONARCH_LANGUAGE,
} from 'better-json5/portable';
import { createInMemoryHostTransportPair, HostRpcEndpoint } from 'src/host/rpc';
import { bindExtHostRuntime } from 'src/host/extHostRuntime';
import type { ExtHostServiceMap, MainThreadServiceMap } from 'src/host/protocol';
import {
  BUILTIN_ANH_JSON5_SCHEMAS,
  inferMonacoLanguageId,
  normalizeMonacoLanguageId,
} from 'src/services/monacoLanguageUtils';

describe('Better JSON5 portable language service & Extension Host RPC', () => {
  it('exports Monaco Monarch grammar and language configuration for json5', () => {
    expect(JSON5_LANGUAGE_ID).toBe('json5');
    expect(JSON5_LANGUAGE_CONFIGURATION.comments.lineComment).toBe('//');
    expect(JSON5_LANGUAGE_CONFIGURATION.comments.blockComment).toEqual(['/*', '*/']);
    expect(JSON5_MONARCH_LANGUAGE.tokenPostfix).toBe('.json');
    expect(JSON5_MONARCH_LANGUAGE.tokenizer.object).toBeDefined();
    expect(JSON5_MONARCH_LANGUAGE.tokenizer.objectValue).toBeDefined();
  });

  it('validates JSON5 syntax, trailing commas, comments, hex, Infinity/NaN, and catches syntax errors', async () => {
    const service = createPortableJson5LanguageService();
    const validDoc = `{
  // 单行注释
  unquotedKey: 'single-quoted',
  /* 块注释 */
  hex: 0xFF,
  leadingDot: .5,
  trailingDot: 5.,
  inf: Infinity,
  negInf: -Infinity,
  nanVal: NaN,
  中文键: "支持中文键名",
  list: [1, 2, 3,],
}`;
    const validDiags = await service.validate({
      uri: 'file:///sample.json5',
      text: validDoc,
      version: 1,
    });
    expect(validDiags).toEqual([]);

    const invalidDoc = `{
  foo: "bar"
  baz: 123
}`;
    const invalidDiags = await service.validate({
      uri: 'file:///broken.json5',
      text: invalidDoc,
      version: 1,
    });
    expect(invalidDiags.length).toBeGreaterThan(0);
    service.dispose();
  });

  it('runs full Better JSON5 features over Extension Host RPC with built-in ANH schemas', async () => {
    const [mainTransport, extTransport] = createInMemoryHostTransportPair({ clone: true });
    const extEndpoint = new HostRpcEndpoint(extTransport);
    const runtime = bindExtHostRuntime(extEndpoint);
    const mainEndpoint = new HostRpcEndpoint(mainTransport);

    mainEndpoint.register<
      MainThreadServiceMap['main.readSchema']['params'],
      MainThreadServiceMap['main.readSchema']['result']
    >('main.readSchema', ({ uri }) => {
      if (uri.endsWith('/custom.schema.json')) {
        return JSON.stringify({
          $schema: 'http://json-schema.org/draft-07/schema#',
          type: 'object',
          properties: {
            chapterLimit: { type: 'number', description: '单章字数上限' },
          },
          required: ['chapterLimit'],
        });
      }
      throw new Error(`Not found: ${uri}`);
    });

    const call = <M extends keyof ExtHostServiceMap>(
      method: M,
      params: ExtHostServiceMap[M]['params'],
    ) => mainEndpoint.call<ExtHostServiceMap[M]['params'], ExtHostServiceMap[M]['result']>(method, params);

    await call('json5.configure', {
      validate: true,
      schemas: [...BUILTIN_ANH_JSON5_SCHEMAS],
      trailingCommas: 'all',
      keyQuotes: 'none-double',
      stringQuotes: 'single',
    });

    // 1. Built-in ANH role schema: validation + color decorator + hover + completion
    const roleDoc = `[
  {
    name: '林雾',
    type: '主角',
    color: '#4FC3F7',
    customUserField: 'allowed',
  },
]`;
    const roleDiags = await call('json5.validate', {
      uri: 'file:///novel-helper/character-gallery.json5',
      text: roleDoc,
      version: 1,
    });
    expect(roleDiags).toEqual([]);

    const colors = await call('json5.colors', {
      uri: 'file:///novel-helper/character-gallery.json5',
      text: roleDoc,
      version: 1,
    });
    expect(colors.length).toBe(1);
    expect(colors[0]?.color.blue).toBeGreaterThan(0.9);

    const hover = await call('json5.hover', {
      uri: 'file:///novel-helper/character-gallery.json5',
      text: roleDoc,
      version: 1,
      position: { line: 4, character: 6 },
    });
    expect(hover).not.toBeNull();
    expect(JSON.stringify(hover?.contents)).toContain('高亮文字颜色');

    const completionDoc = `{
  
}`;
    const completions = await call('json5.complete', {
      uri: 'file:///project-config.json5',
      text: completionDoc,
      version: 1,
      position: { line: 1, character: 2 },
    });
    const labels = (completions?.items ?? []).map((item) => item.label);
    expect(labels).toContain('novelHelperDir');
    expect(labels).toContain('characterKeywords');

    // 2. Workspace-relative $schema resolution over bidirectional RPC
    const customSchemaDoc = `{
  $schema: './custom.schema.json',
  chapterLimit: 'not-a-number',
}`;
    const customDiags = await call('json5.validate', {
      uri: 'file:///configs/settings.json5',
      text: customSchemaDoc,
      version: 1,
    });
    expect(customDiags.length).toBeGreaterThan(0);

    // 3. Formatting with quotes, trailing commas, and json5-fmt: off/on directive
    const unformatted = `{
  "b": "two",
  // json5-fmt: off
  "raw":   [1,2,3],
  // json5-fmt: on
  "a": "one",
}`;
    const fmtEdits = await call('json5.format', {
      uri: 'file:///fmt.json5',
      text: unformatted,
      version: 1,
      options: { tabSize: 2, insertSpaces: true },
    });
    const formatted = applyPortableTextEdits(unformatted, fmtEdits);
    expect(formatted).toContain("b: 'two',");
    expect(formatted).toContain("a: 'one',");
    expect(formatted).toContain('"raw":   [1,2,3],');

    // 4. Sorting keys
    const sortInput = `{\n  b: 'two',\n  a: 'one',\n}`;
    const sortEdits = await call('json5.sort', {
      uri: 'file:///sort.json5',
      text: sortInput,
      version: 2,
      options: { tabSize: 2, insertSpaces: true },
    });
    const sorted = applyPortableTextEdits(sortInput, sortEdits);
    expect(sorted.indexOf('a:')).toBeLessThan(sorted.indexOf('b:'));

    // 5. Document symbols & folding ranges
    const symbols = await call('json5.symbols', {
      uri: 'file:///sort.json5',
      text: sorted,
      version: 3,
    });
    expect(symbols.map((s) => s.name)).toEqual(['a', 'b']);

    const folding = await call('json5.folding', {
      uri: 'file:///sort.json5',
      text: sorted,
      version: 3,
    });
    expect(folding.length).toBeGreaterThan(0);

    runtime.dispose();
    extEndpoint.dispose();
    mainEndpoint.dispose();
  });

  it('infers and normalizes Monaco language IDs for JSON, JSONC, and ANH JSON5 extensions', () => {
    expect(normalizeMonacoLanguageId('jsonc')).toBe('json');
    expect(inferMonacoLanguageId('layout.json')).toBe('json');
    expect(inferMonacoLanguageId('settings.jsonc')).toBe('json');
    expect(inferMonacoLanguageId('project-config.json5')).toBe('json5');
    expect(inferMonacoLanguageId('roles.ojson5')).toBe('json5');
    expect(inferMonacoLanguageId('relations.rjson5')).toBe('json5');
    expect(inferMonacoLanguageId('story.tjson5')).toBe('json5');
    expect(inferMonacoLanguageId('.wcignore')).toBe('ini');
  });
});
