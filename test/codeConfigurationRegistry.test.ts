import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setActivePinia } from 'pinia';
import {
  CODE_CONFIGURATION_CONTRIBUTIONS,
  CODE_CONFIGURATION_REGISTRY,
  resolveTypesetSettings,
  formatTypesetDocument,
  TYPESET_SETTING_KEYS,
} from '@anh/compat-core';
import {
  createConfigurationModel,
  ConfigurationTarget,
} from '@anh/compat-core/configuration-model';
import { CodeConfigurationRegistry } from '../src/services/codeConfigurationRegistry';
import {
  CodeConfigurationService,
  codeConfiguration,
  parseCodeSettings,
} from '../src/services/codeConfiguration';
import { codeConfigurationRegistry } from '../src/services/codeConfigurationRegistry';
import { readProjectText, writeProjectText } from '../src/services/projectCompatibility';
import type { FsEntry } from '../src/services/filesystem';

const owned: { dispose(): unknown }[] = [];
afterEach(() => {
  owned
    .splice(0)
    .reverse()
    .forEach((item) => item.dispose());
  vi.unstubAllGlobals();
});
const schema = {
  title: '示例扩展',
  scope: 'language-overridable',
  properties: {
    'sample.level': { type: 'integer', default: 1, minimum: 0, future: { retained: true } },
    'sample.options': { type: 'object', default: { a: 1, b: 2 } },
    'sample.list': { type: 'array', default: ['base'] },
    'sample.window': { type: 'boolean', default: false, scope: 'window' },
  },
};
function fixture() {
  const registry = new CodeConfigurationRegistry(),
    service = new CodeConfigurationService(undefined, () => ({}), registry);
  owned.push(service);
  const register = (
    owner: string,
    configuration: unknown = schema,
    configurationDefaults: unknown = {},
  ) => {
    const handle = registry.registerManifest(owner, {
      contributes: { configuration, configurationDefaults },
    });
    owned.push(handle);
    return handle;
  };
  return { registry, service, register };
}
describe('runtime Code configuration contributions', () => {
  it('filters settings by contributing extension and search words without exposing another extension\'s schema', () => {
    const registry = new CodeConfigurationRegistry();
    const owner = registry.registerManifest('Publisher.Writing', { contributes: { configuration: { properties: {
      'writing.enter': { type: 'boolean', description: '智能 回车' },
    } } } });
    const other = registry.registerManifest('Publisher.Other', { contributes: { configuration: { properties: {
      'writing.enter': { type: 'boolean', description: 'shadowed' }, 'other.enter': { type: 'boolean' },
    } } } });
    expect(registry.matchesQuery('writing.enter', '@ext:PUBLISHER.WRITING 智能 回车')).toBe(true);
    expect(registry.matchesQuery('writing.enter', '@ext:Publisher.Other')).toBe(false);
    expect(registry.matchesQuery('other.enter', '@ext:Publisher.Writing')).toBe(false);
    expect(registry.matchesQuery('writing.enter', '智能 missing')).toBe(false);
    expect(registry.matchesQuery('missing', '')).toBe(false);
    owner.dispose();
    expect(registry.matchesQuery('writing.enter', '@ext:Publisher.Other shadowed')).toBe(true);
    other.dispose(); expect(registry.matchesQuery('writing.enter', '')).toBe(false);
  });
  it('refreshes extension filters when ownership changes even if the schema and defaults are identical', () => {
    const registry = new CodeConfigurationRegistry(), manifest = { contributes: { configuration: { properties: { 'same.setting': { type: 'boolean', default: false } } } } };
    const first = registry.registerManifest('Publisher.First', manifest), second = registry.registerManifest('Publisher.Second', manifest);
    const changes = vi.fn(), listener = registry.onDidChange(changes);
    first.dispose();
    expect(changes).toHaveBeenCalledWith({ changes: [{ key: 'same.setting' }] });
    expect(registry.matchesQuery('same.setting', '@ext:Publisher.First')).toBe(false);
    expect(registry.matchesQuery('same.setting', '@ext:Publisher.Second')).toBe(true);
    listener.dispose(); second.dispose();
  });
  it('resolves an explicit project snapshot before the UI store exists', () => {
    setActivePinia(undefined);
    const registration = codeConfigurationRegistry.registerManifest('early-anh', {
      contributes: CODE_CONFIGURATION_CONTRIBUTIONS,
    });
    owned.push(registration);
    expect(
      codeConfiguration
        .resolveConfiguration({ 'andrea.typeset.blankLinesBetweenParas': 3 })
        .get('andrea.typeset.blankLinesBetweenParas'),
    ).toBe(3);
    expect(codeConfiguration.resolveConfiguration({}).get('andrea.typeset.enableSmartEnter')).toBe(
      true,
    );
    expect(codeConfiguration.resolveConfiguration({}).get('editor.tabSize')).toBe(4);
  });
  it('has no ANH settings until its original manifest contribution is installed', () => {
    const { registry, service } = fixture();
    expect(Object.keys(registry.properties)).toEqual([]);
    expect(service.getConfiguration().has('andrea.typeset.enableSmartEnter')).toBe(false);
    const handle = registry.registerManifest('ANH', {
      contributes: CODE_CONFIGURATION_CONTRIBUTIONS,
    });
    owned.push(handle);
    expect(Object.keys(registry.properties).sort()).toEqual(
      Object.keys(CODE_CONFIGURATION_REGISTRY).sort(),
    );
    for (const [key, property] of Object.entries(CODE_CONFIGURATION_REGISTRY))
      if (property.default !== undefined)
        expect(service.getConfiguration().get(key)).toEqual(property.default);
    expect(
      service.getConfiguration('editor', { languageId: 'markdown' }).get('quickSuggestions'),
    ).toEqual({ other: true, comments: true, strings: true });
    handle.dispose();
    expect(service.getConfiguration().has('andrea.typeset.enableSmartEnter')).toBe(false);
  });
  it('reads section arrays, inherited scope, legacy allOf and implicit type defaults without exposing mutable schema state', () => {
    const { registry, register } = fixture(),
      manifestSchema = structuredClone(schema);
    register('sample', [
      manifestSchema,
      {
        allOf: [
          {
            properties: {
              'implicit.flag': { type: 'boolean' },
              'implicit.array': { type: 'array' },
            },
          },
        ],
      },
    ]);
    manifestSchema.properties['sample.level'].default = 90;
    const properties = registry.properties;
    properties['sample.level']!.default = 100;
    expect(registry.properties['sample.level']).toMatchObject({
      default: 1,
      scope: 'language-overridable',
      future: { retained: true },
    });
    expect(registry.getDefaults()).toMatchObject({ 'implicit.flag': false, 'implicit.array': [] });
    const defaults = registry.getDefaults();
    (defaults['sample.options'] as { a: number }).a = 10;
    expect(registry.getDefaults()['sample.options']).toEqual({ a: 1, b: 2 });
  });
  it('keeps the original unset indentation behavior with an explicit nullable Code manifest default', () => {
    const { registry, service } = fixture();
    owned.push(registry.registerManifest('anh', { contributes: CODE_CONFIGURATION_CONTRIBUTIONS }));
    const config = service.getConfiguration();
    expect(config.get('andrea.typeset.firstLineIndentSpaces')).toBeNull();
    const values = Object.fromEntries(TYPESET_SETTING_KEYS.map((key) => [key, config.get(key)]));
    expect(
      formatTypesetDocument('正文。', resolveTypesetSettings(values, { tabSize: 3 }), 'normalize'),
    ).toBe('   正文。');
    expect(
      formatTypesetDocument(
        '正文。',
        resolveTypesetSettings({ ...values, 'andrea.typeset.firstLineIndentSpaces': 0 }),
        'normalize',
      ),
    ).toBe('正文。');
    expect(
      formatTypesetDocument(
        '正文。',
        resolveTypesetSettings({ ...values, 'andrea.typeset.firstLineIndentSpaces': 2 }),
        'normalize',
      ),
    ).toBe('  正文。');
  });
  it('merges contributed object defaults, replaces arrays and applies language defaults at the original precedence', () => {
    const { registry, service, register } = fixture();
    register('sample');
    const override = register('defaults', undefined, {
      'sample.options': { b: 3, c: 4 },
      'sample.list': ['override'],
      '[markdown][plaintext]': { 'sample.level': 2, 'sample.window': true },
      '[markdown]': { 'sample.level': 3 },
    });
    const snapshot = service.getConfiguration('sample', { languageId: 'markdown' });
    expect(snapshot.get('options')).toEqual({ a: 1, b: 3, c: 4 });
    expect(snapshot.get('list')).toEqual(['override']);
    expect(snapshot.get('level')).toBe(3);
    expect(snapshot.get('window')).toBe(false);
    expect(snapshot.inspect('level')).toMatchObject({ defaultValue: 1, defaultLanguageValue: 3 });
    expect(service.getConfiguration('sample', { languageId: 'plaintext' }).get('level')).toBe(2);
    expect(
      createConfigurationModel(
        {
          defaults: registry.getDefaults(),
          workspace: { 'sample.level': 6, '[markdown]': { 'sample.level': 9 } },
        },
        'sample',
        'markdown',
        undefined,
        registry.properties,
      ).get('level'),
    ).toBe(9);
    override.dispose();
    expect(snapshot.get('level')).toBe(3);
    expect(service.getConfiguration('sample', { languageId: 'markdown' }).get('level')).toBe(1);
  });
  it('emits scoped changes for a language default without invalidating unrelated settings or languages', () => {
    const { service, register } = fixture();
    register('sample');
    const changes: { md: boolean; txt: boolean; unrelated: boolean }[] = [];
    owned.push(
      service.onDidChangeConfiguration((event) =>
        changes.push({
          md: event.affectsConfiguration('sample.level', { languageId: 'markdown' }),
          txt: event.affectsConfiguration('sample', { languageId: 'plaintext' }),
          unrelated: event.affectsConfiguration('other'),
        }),
      ),
    );
    const contribution = register('defaults', null, { '[markdown]': { 'sample.level': 7 } });
    expect(changes).toEqual([{ md: true, txt: false, unrelated: false }]);
    contribution.dispose();
    expect(changes).toHaveLength(2);
    expect(changes[1]).toEqual(changes[0]);
    service.dispose();
    register('after-dispose', null, { 'sample.level': 8 });
    expect(changes).toHaveLength(2);
  });
  it('keeps installed schema ownership stable and restores remaining contributions after removal', () => {
    const { service, registry, register } = fixture(),
      first = register('first');
    register('second', { properties: { 'sample.level': { type: 'string', default: 'second' } } });
    expect(service.getConfiguration('sample').get('level')).toBe(1);
    expect(() => register('FIRST')).toThrow('already registered');
    first.dispose();
    expect(registry.properties['sample.level']!.type).toBe('string');
    expect(service.getConfiguration('sample').get('level')).toBe('second');
    first.dispose();
    expect(service.getConfiguration('sample').get('level')).toBe('second');
  });
  it('keeps prototype-like keys as data without polluting other objects', () => {
    const { registry, register, service } = fixture();
    register(
      'safe',
      JSON.parse(
        '{"properties":{"__proto__.safe":{"type":"boolean","default":true},"constructor.option":{"type":"string","default":"ok"}}}',
      ),
    );
    expect(service.getConfiguration().get('__proto__.safe')).toBe(true);
    expect(service.getConfiguration().get('constructor.option')).toBe('ok');
    expect(({} as { safe?: boolean }).safe).toBeUndefined();
    expect(Object.keys(registry.properties)).toHaveLength(2);
  });
  it('writes language overrides to the original JSONC and preserves values after uninstalling their schema', async () => {
    const { service, register } = fixture(),
      contribution = register('sample');
    vi.stubGlobal('localStorage', { getItem: () => null });
    const root: FsEntry = {
      kind: 'directory',
      name: 'Book',
      path: await mkdtemp(join(tmpdir(), 'anh-runtime-config-')),
    };
    try {
      const before =
        '{\r\n // 原 Code 注释\r\n "future": { "x": 1 },\r\n "sample.level": 4\r\n}\r\n';
      await writeProjectText(root, '.vscode/settings.json', before);
      await service.setRoot(root);
      const configuration = service.getConfiguration('sample', { root, languageId: 'markdown' });
      await configuration.update('level', 6, ConfigurationTarget.Workspace, true);
      await expect(
        configuration.update('window', true, ConfigurationTarget.Workspace, true),
      ).rejects.toThrow('语言覆盖');
      const persisted = (await readProjectText(root, '.vscode/settings.json'))!;
      expect(persisted).toContain('// 原 Code 注释\r\n');
      expect(parseCodeSettings(persisted)).toMatchObject({
        future: { x: 1 },
        'sample.level': 4,
        '[markdown]': { 'sample.level': 6 },
      });
      contribution.dispose();
      expect(await readProjectText(root, '.vscode/settings.json')).toBe(persisted);
      expect(
        service.getConfiguration('sample', { root, languageId: 'markdown' }).get('level'),
      ).toBe(6);
      expect(service.getConfiguration('sample').get('window')).toBeUndefined();
      register('sample');
      expect(
        service.getConfiguration('sample', { root, languageId: 'markdown' }).get('level'),
      ).toBe(6);
    } finally {
      await rm(root.path!, { recursive: true, force: true });
    }
  });
});
