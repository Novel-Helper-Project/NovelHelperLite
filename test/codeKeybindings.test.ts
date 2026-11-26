import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Monaco from 'monaco-editor';
import { CODE_EDITOR_CONTRIBUTIONS, parseContributedKeybinding } from '@anh/compat-core';
import { codeContextKeys } from '../src/services/codeContext';
import { codeKeybindingSources, registerCodeKeybindings, isCodeKeybindingEnabled } from '../src/services/codeKeybindings';
import type { OpenFile } from '../src/stores/workspace';

const state = vi.hoisted(() => ({ available: new Set<string>(), changed: () => {}, configChanged: () => {},
  values: {} as Record<string, unknown>, dispatch: vi.fn<(uid: number, command: string, args: unknown[], guard: () => boolean) => Promise<void>>(() => Promise.resolve()) }));
vi.mock('../src/services/codeApi', () => ({ hasCodeCommand: (id: string) => state.available.has(id), executeCodeCommandGuarded: state.dispatch,
  onDidChangeCodeCommands: (fn: () => void) => { state.changed = fn; return { dispose: () => { state.changed = () => {}; } }; } }));
vi.mock('../src/services/codeConfiguration', () => ({ codeConfiguration: {
  getConfiguration: () => ({ get: (key: string) => state.values[key] }),
  onDidChangeConfiguration: (fn: () => void) => { state.configChanged = fn; return { dispose() {} }; },
} }));
vi.mock('monaco-editor', () => ({ KeyMod: { CtrlCmd: 2048, Shift: 1024, Alt: 512, WinCtrl: 256, chord: (a: number, b: number) => a | b << 16 },
  KeyCode: { Enter: 3, KeyI: 39, KeyK: 41, KeyC: 33, F1: 59 }, editor: { EditorOption: { acceptSuggestionOnEnter: 1 } } }));
import { bindCodeMonacoKeybindings, toMonacoKeybinding } from '../src/services/codeMonacoKeybindings';

const disposables: { dispose(): unknown }[] = [];
afterEach(() => { disposables.splice(0).reverse().forEach(item => item.dispose()); state.available.clear(); state.values = {}; codeContextKeys.value = {}; state.dispatch.mockClear(); });
const register = (keybindings: unknown[], commands: unknown[] = []) => {
  const registration = registerCodeKeybindings('test.keys', { contributes: { keybindings, commands } }); disposables.push(registration); return registration;
};
function editorFixture() {
  const actions = new Map<string, Monaco.editor.IActionDescriptor>(), contexts = new Map<string, unknown>();
  let supported = true;
  let start = () => {}, end = () => {}, language = () => {}, options = () => {};
  const model = {}, file = { uid: 91, editorInstanceId: 92, path: '/book.md' } as OpenFile;
  const editor = {
    getModel: () => ({ ...model, getLanguageId: () => 'markdown' }), getOption: () => 'on',
    createContextKey: (key: string, initial: unknown) => { contexts.set(key, initial); return { set: (value: unknown) => contexts.set(key, value), reset: () => contexts.delete(key) }; },
    addAction: (action: Monaco.editor.IActionDescriptor) => { actions.set(action.id, action); return { dispose: () => actions.delete(action.id) }; },
    getAction: (id: string) => actions.has(id) ? { isSupported: () => supported } : null,
    onDidCompositionStart: (fn: () => void) => { start = fn; return { dispose() {} }; }, onDidCompositionEnd: (fn: () => void) => { end = fn; return { dispose() {} }; },
    onDidChangeModelLanguage: (fn: () => void) => { language = fn; return { dispose() {} }; }, onDidChangeConfiguration: (fn: () => void) => { options = fn; return { dispose() {} }; },
  };
  const stableModel = { getLanguageId: () => 'markdown' }; editor.getModel = () => stableModel;
  const binding = bindCodeMonacoKeybindings(editor as unknown as Monaco.editor.IStandaloneCodeEditor, () => file, 'win'); disposables.push(binding);
  return { actions, contexts, file, editor, binding, supported: (value: boolean) => { supported = value; }, start: () => start(), end: () => end(), language: () => language(), options: () => options() };
}

describe('Code declaration keybindings', () => {
  it('generates exactly the original Code manifest shortcuts and conditions', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../andrea-novel-helper/package.json', import.meta.url), 'utf8')) as { contributes: { keybindings: unknown } };
    expect(CODE_EDITOR_CONTRIBUTIONS.keybindings).toEqual(manifest.contributes.keybindings);
    expect(CODE_EDITOR_CONTRIBUTIONS.keybindings?.map(item => item.command)).toEqual(['andrea.smartEnter', 'andrea.quickSettings']);
  });
  it('parses platform overrides, modifiers and two-stroke chords without interpreting command text', () => {
    const binding = { key: 'ctrl+k ctrl+c', mac: 'cmd+k cmd+c', linux: '', command: 'test.command' };
    expect(parseContributedKeybinding(binding, 'win')?.map(item => [item.key, item.ctrl, item.meta])).toEqual([['k', true, false], ['c', true, false]]);
    expect(parseContributedKeybinding(binding, 'mac')?.every(item => item.meta && !item.ctrl)).toBe(true);
    expect(parseContributedKeybinding(binding, 'linux')).toBeUndefined();
    for (const key of ['hyper+i', 'ctrl+k ctrl+c ctrl+i', 'ctrl++i', '']) expect(parseContributedKeybinding({ key, command: 'x' }, 'win')).toBeUndefined();
    expect(parseContributedKeybinding({ key: 'enter', command: '-test.command' }, 'win')).toBeUndefined();
  });
  it('maps Ctrl and Command separately on Mac and preserves native chord numbers', () => {
    const key = { key: 'ctrl+alt+i', command: 'x' };
    expect(toMonacoKeybinding(key, 'win')).toBe(2048 | 512 | 39);
    expect(toMonacoKeybinding(key, 'mac')).toBe(256 | 512 | 39);
    expect(toMonacoKeybinding({ ...key, mac: 'cmd+i' }, 'mac')).toBe(2048 | 39);
    expect(toMonacoKeybinding({ ...key, key: 'ctrl+k ctrl+c' }, 'win')).toBe((2048 | 41) | (2048 | 33) << 16);
    expect(toMonacoKeybinding({ ...key, key: '[KeyI]' }, 'win')).toBeUndefined();
  });
  it('ignores malformed declarations and releases only its own registration', () => {
    const old = register([null, { key: 7, command: 'x' }, { key: 'enter', command: 'x', when: 1 }, { key: 'enter', command: 'x' }]);
    expect(codeKeybindingSources()[0]?.bindings).toHaveLength(1);
    old.dispose(); const newer = register([{ key: 'f1', command: 'y' }]); old.dispose();
    expect(codeKeybindingSources()[0]?.bindings[0]?.command).toBe('y'); newer.dispose(); expect(codeKeybindingSources()).toEqual([]);
  });
  it('attaches and removes native actions as commands appear and contributions retire', async () => {
    const source = register([{ key: 'ctrl+alt+i', command: 'test.quick', args: { mode: 'original' }, when: 'editorTextFocus' }]);
    const f = editorFixture(); expect(f.actions.size).toBe(0);
    state.available.add('test.quick'); state.changed(); const action = [...f.actions.values()][0]!;
    await action.run(f.editor as unknown as Monaco.editor.ICodeEditor);
    expect(state.dispatch).toHaveBeenCalledWith(92, 'test.quick', [{ mode: 'original' }], expect.any(Function));
    const guard = state.dispatch.mock.calls[0]?.[3] as unknown as () => boolean; expect(guard()).toBe(true);
    expect(isCodeKeybindingEnabled(92, 'test.quick')).toBe(true);
    f.supported(false); expect(guard()).toBe(false); f.supported(true);
    source.dispose(); expect(f.actions.size).toBe(0); expect(guard()).toBe(false); expect(isCodeKeybindingEnabled(92, 'test.quick')).toBe(false);
    await action.run(f.editor as unknown as Monaco.editor.ICodeEditor); expect(state.dispatch).toHaveBeenCalledOnce();
  });
  it('mirrors extension/config keys but leaves Monaco suggestion and selection keys native', () => {
    state.available.add('test.enter'); codeContextKeys.value = { 'ext.enabled': true };
    register([{ key: 'enter', command: 'test.enter', when: 'editorTextFocus && ext.enabled && !suggestWidgetVisible && config.editor.acceptSuggestionOnEnter == off' }],
      [{ command: 'test.enter', title: 'Enter', enablement: 'config.ext.feature' }]);
    const f = editorFixture(), condition = [...f.actions.values()][0]!.precondition!;
    expect(condition).toContain('!suggestWidgetVisible'); expect(condition).toContain('(config.ext.feature)');
    expect(f.contexts.get('ext.enabled')).toBe(true); expect(f.contexts.get('config.editor.acceptSuggestionOnEnter')).toBe('on');
    expect(f.contexts.has('suggestWidgetVisible')).toBe(false); expect(f.contexts.has('editorTextFocus')).toBe(false);
    state.values = { 'editor.acceptSuggestionOnEnter': 'off', 'ext.feature': true }; state.configChanged();
    expect(f.contexts.get('config.editor.acceptSuggestionOnEnter')).toBe('off'); expect(f.contexts.get('config.ext.feature')).toBe(true);
    codeContextKeys.value = {}; expect(f.contexts.has('ext.enabled')).toBe(false);
    f.binding.dispose(); expect(f.contexts.size).toBe(0); expect(f.actions.size).toBe(0);
  });
  it('does not dispatch during composition and retires queued work after rename, unload or command changes', async () => {
    state.available.add('test.enter'); register([{ key: 'enter', command: 'test.enter' }]); const f = editorFixture();
    const action = [...f.actions.values()][0]!;
    f.start(); await action.run(f.editor as unknown as Monaco.editor.ICodeEditor); expect(state.dispatch).not.toHaveBeenCalled();
    expect(isCodeKeybindingEnabled(92, 'test.enter')).toBe(false);
    f.end(); await action.run(f.editor as unknown as Monaco.editor.ICodeEditor);
    const guard = state.dispatch.mock.calls[0]?.[3] as unknown as () => boolean; expect(guard()).toBe(true);
    f.file.path = '/renamed.md'; expect(guard()).toBe(false); f.file.path = '/book.md';
    state.changed(); expect(guard()).toBe(false);
    const next = [...f.actions.values()][0]!; await next.run(f.editor as unknown as Monaco.editor.ICodeEditor);
    const nextGuard = state.dispatch.mock.calls[1]?.[3] as unknown as () => boolean;
    f.binding.dispose(); expect(nextGuard()).toBe(false);
  });
});
