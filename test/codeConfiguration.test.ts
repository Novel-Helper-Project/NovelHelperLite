import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  CODE_CONFIGURATION_REGISTRY,
  CODE_CONFIGURATION_VERSION,
  createConfiguration,
  ConfigurationTarget,
  CODE_CONFIGURATION_CONTRIBUTIONS,
} from '@anh/compat-core';
import {
  CodeConfigurationService,
  editCodeSettings,
  parseCodeSettings,
} from '../src/services/codeConfiguration';
import { readProjectText, writeProjectText } from '../src/services/projectCompatibility';
import type { FsEntry } from '../src/services/filesystem';
import { codeConfigurationRegistry } from '../src/services/codeConfigurationRegistry';

let root: FsEntry;
const owned: { dispose(): unknown }[] = [];
beforeEach(async () => {
  owned.push(
    codeConfigurationRegistry.registerManifest('anh-test', {
      contributes: CODE_CONFIGURATION_CONTRIBUTIONS,
    }),
  );
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
  });
  root = {
    kind: 'directory',
    name: 'fixture',
    path: await fs.mkdtemp(path.join(os.tmpdir(), 'anh-config-')),
  };
});
afterEach(async () => {
  owned
    .splice(0)
    .reverse()
    .forEach((item) => item.dispose());
  vi.unstubAllGlobals();
  await fs.rm(root.path!, { recursive: true, force: true });
});
describe('Code configuration parity', () => {
  it('takes every setting/default from the current Code manifest', async () => {
    const manifest = JSON.parse(
      await fs.readFile(new URL('../../andrea-novel-helper/package.json', import.meta.url), 'utf8'),
    );
    const properties = Object.assign(
      {},
      ...[manifest.contributes.configuration].flat().map((section) => section.properties),
    );
    expect(CODE_CONFIGURATION_VERSION).toBe(manifest.version);
    expect(Object.keys(CODE_CONFIGURATION_REGISTRY).sort()).toEqual(Object.keys(properties).sort());
    for (const [key, property] of Object.entries(properties))
      expect(CODE_CONFIGURATION_REGISTRY[key]?.default).toEqual(
        (property as { default?: unknown }).default,
      );
  });
  it('merges objects, replaces arrays and applies language overrides after ordinary scopes', () => {
    const cfg = createConfiguration(
      {
        defaults: {
          'editor.options': { a: 1, b: 2 },
          'editor.array': [1],
          '[markdown]': { 'editor.options': { a: 10 } },
        },
        global: { 'editor.options': { b: 3 }, 'editor.array': [2, 3] },
        workspace: {
          'editor.options': { a: 4 },
          '[markdown][plaintext]': { 'editor.options': { b: 9 } },
          '[markdown]': { 'editor.options': { b: 8 } },
        },
      },
      'editor',
      'markdown',
    );
    expect(cfg.get('options')).toEqual({ a: 10, b: 8 });
    expect(cfg.get('array')).toEqual([2, 3]);
    expect(cfg.inspect('options')).toMatchObject({
      key: 'editor.options',
      defaultValue: { a: 1, b: 2 },
      globalValue: { b: 3 },
      workspaceValue: { a: 4 },
      workspaceLanguageValue: { b: 8 },
    });
    const value = cfg.get<{ a: number }>('options')!;
    value.a = 999;
    expect(cfg.get('options.a')).toBe(10);
    expect(cfg.has('unknown')).toBe(false);
    expect(cfg.get('unknown', 7)).toBe(7);
  });
  it('keeps null and dotted section reads, without exposing prototype properties', () => {
    const cfg = createConfiguration({
      defaults: {},
      workspace: JSON.parse('{"foo.bar":null,"__proto__.polluted":true,"constructor":2}'),
    });
    expect(cfg.get('foo')).toEqual({ bar: null });
    expect(cfg.get('foo.bar', 'fallback')).toBe(null);
    expect(cfg.has('toString')).toBe(false);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();
  });
  it('honors the Code registry scope instead of applying invalid language overrides', () => {
    const cfg = createConfiguration(
      {
        workspace: {
          'andrea.typeset.enableSmartEnter': false,
          '[markdown]': { 'andrea.typeset.enableSmartEnter': true, 'editor.tabSize': 2 },
        },
      },
      undefined,
      'markdown',
    );
    expect(cfg.get('andrea.typeset.enableSmartEnter')).toBe(false);
    expect(cfg.get('editor.tabSize')).toBe(2);
  });
  it('preserves comments, unknown properties and CRLF while updating/resetting', () => {
    const source =
      '{\r\n  // Keep this comment\r\n  "future": { "x": 1 },\r\n  "andrea.typeset.enableSmartEnter": false,\r\n}\r\n';
    const updated = editCodeSettings(
      source,
      'andrea.typeset.blankLinesBetweenParas',
      2,
      'markdown',
    );
    expect(updated).toContain('// Keep this comment\r\n');
    expect(updated).toContain('"future": { "x": 1 }');
    expect(parseCodeSettings(updated)).toMatchObject({
      future: { x: 1 },
      '[markdown]': { 'andrea.typeset.blankLinesBetweenParas': 2 },
    });
    const reset = editCodeSettings(updated, 'andrea.typeset.enableSmartEnter', undefined);
    expect(parseCodeSettings(reset)).not.toHaveProperty('andrea.typeset.enableSmartEnter');
    expect(() => editCodeSettings('{ broken', 'x', 1)).toThrow('格式错误');
  });
  it('writes the real Code settings file and captures the workspace before a queued update', async () => {
    const second: FsEntry = {
      kind: 'directory',
      name: 'other',
      path: path.join(root.path!, 'other'),
    };
    await fs.mkdir(second.path!);
    await writeProjectText(root, '.vscode/settings.json', '{\n // preserve\n "unknown": 42\n}\n');
    const service = new CodeConfigurationService();
    owned.push(service);
    await service.setRoot(root);
    const original = service.getConfiguration('andrea.typeset');
    await service.setRoot(second);
    await original.update('blankLinesBetweenParas', 2, ConfigurationTarget.Workspace);
    expect(
      parseCodeSettings(await readProjectText(root, '.vscode/settings.json'))[
        'andrea.typeset.blankLinesBetweenParas'
      ],
    ).toBe(2);
    expect(await readProjectText(second, '.vscode/settings.json')).toBeNull();
    expect(await readProjectText(root, '.vscode/settings.json')).toContain('// preserve');
    await service.setRoot(root);
    expect(service.getConfiguration('andrea.typeset').get('blankLinesBetweenParas')).toBe(2);
    await service
      .getConfiguration('andrea.typeset')
      .update('blankLinesBetweenParas', undefined, ConfigurationTarget.Workspace);
    expect(service.getConfiguration('andrea.typeset').get('blankLinesBetweenParas')).toBe(
      CODE_CONFIGURATION_REGISTRY['andrea.typeset.blankLinesBetweenParas']?.default,
    );
  });
  it('refuses to overwrite malformed settings and emits scoped events', async () => {
    const service = new CodeConfigurationService();
    owned.push(service);
    await service.setRoot(root);
    const events: boolean[] = [];
    const disposable = service.onDidChangeConfiguration((event) =>
      events.push(event.affectsConfiguration('andrea.typeset', { root })),
    );
    await service
      .getConfiguration()
      .update('andrea.typeset.enableSmartEnter', false, ConfigurationTarget.Workspace);
    expect(events).toContain(true);
    disposable.dispose();
    await writeProjectText(root, '.vscode/settings.json', '{ broken');
    await expect(
      service
        .getConfiguration()
        .update('andrea.typeset.enableSmartEnter', true, ConfigurationTarget.Workspace),
    ).rejects.toThrow('格式错误');
    expect(await readProjectText(root, '.vscode/settings.json')).toBe('{ broken');
  });
  it('does not turn ordinary saves or JSONC-only edits into configuration change events', async () => {
    const service = new CodeConfigurationService(); owned.push(service);
    await writeProjectText(root, '.vscode/settings.json', '{"unknown":{"a":1,"b":[2,3]},"AndreaNovelHelper.typo.autoScanOnChange":false}');
    await service.setRoot(root);
    const changed = vi.fn(); owned.push(service.onDidChangeConfiguration(changed));
    await service.load(root, true); expect(changed).not.toHaveBeenCalled();
    await writeProjectText(root, '.vscode/settings.json', '{ // comment and order only\n "AndreaNovelHelper.typo.autoScanOnChange":false,"unknown":{"b":[2,3],"a":1}}');
    await service.load(root, true); expect(changed).not.toHaveBeenCalled();
    await writeProjectText(root, '.vscode/settings.json', '{"unknown":{"b":[3,2],"a":1},"AndreaNovelHelper.typo.autoScanOnChange":false}');
    await service.load(root, true); expect(changed).toHaveBeenCalledOnce();
    expect(service.getConfiguration().get('unknown.b')).toEqual([3,2]);
  });
});
