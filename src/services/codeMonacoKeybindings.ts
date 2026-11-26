import * as monaco from 'monaco-editor';
import { watch, watchEffect } from 'vue';
import { parseContributedKeybinding, type ContributedKeybinding, type KeybindingPlatform } from '@anh/compat-core';
import type { OpenFile } from 'src/stores/workspace';
import { codeKeybindingRevision, codeKeybindingSources, registerCodeKeybindingContext } from './codeKeybindings';
import { codeContextKeys } from './codeContext';
import { codeConfiguration } from './codeConfiguration';
import { hasCodeCommand, onDidChangeCodeCommands, executeCodeCommandGuarded } from './codeApi';
import { editorInstanceId } from './editorTabIdentity';

export function toMonacoKeybinding(binding: ContributedKeybinding, platform: KeybindingPlatform): number | undefined {
  const strokes = parseContributedKeybinding(binding, platform);
  if (!strokes) return;
  const keys: Record<string, string> = { enter: 'Enter', escape: 'Escape', esc: 'Escape', tab: 'Tab', space: 'Space', backspace: 'Backspace',
    delete: 'Delete', insert: 'Insert', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
    left: 'LeftArrow', right: 'RightArrow', up: 'UpArrow', down: 'DownArrow', pausebreak: 'PauseBreak', capslock: 'CapsLock',
    numlock: 'NumLock', scrolllock: 'ScrollLock', ';': 'Semicolon', '=': 'Equal', ',': 'Comma', '-': 'Minus', '.': 'Period',
    '/': 'Slash', '`': 'Backquote', '[': 'BracketLeft', ']': 'BracketRight', '\\': 'Backslash', "'": 'Quote',
    numpad_multiply: 'NumpadMultiply', numpad_add: 'NumpadAdd', numpad_subtract: 'NumpadSubtract', numpad_decimal: 'NumpadDecimal', numpad_divide: 'NumpadDivide' };
  const codes: number[] = [];
  for (const stroke of strokes) {
    const name = /^[a-z]$/.test(stroke.key) ? `Key${stroke.key.toUpperCase()}` : /^\d$/.test(stroke.key) ? `Digit${stroke.key}`
      : /^f\d{1,2}$/.test(stroke.key) ? stroke.key.toUpperCase() : /^numpad\d$/.test(stroke.key) ? `Numpad${stroke.key.at(-1)}` : keys[stroke.key];
    const code = name && (monaco.KeyCode as unknown as Record<string, unknown>)[name];
    if (typeof code !== 'number' || !code) return;
    codes.push(code | (stroke.ctrl ? platform === 'mac' ? monaco.KeyMod.WinCtrl : monaco.KeyMod.CtrlCmd : 0)
      | (stroke.meta ? platform === 'mac' ? monaco.KeyMod.CtrlCmd : monaco.KeyMod.WinCtrl : 0)
      | (stroke.alt ? monaco.KeyMod.Alt : 0) | (stroke.shift ? monaco.KeyMod.Shift : 0));
  }
  return codes.length === 2 ? monaco.KeyMod.chord(codes[0]!, codes[1]!) : codes[0];
}
const defaultPlatform = (): KeybindingPlatform => /Mac|iPhone|iPad/i.test(navigator.platform) ? 'mac' : /Win/i.test(navigator.platform) ? 'win' : 'linux';
let nextBinding = 0;
/** Use Monaco's native resolver for focus, suggestions, chords and key propagation. */
export function bindCodeMonacoKeybindings(editor: monaco.editor.IStandaloneCodeEditor, file: () => OpenFile, platform = defaultPlatform()) {
  const uid = editorInstanceId(file()), unique = ++nextBinding;
  let disposed = false, composing = false;
  let actions: { dispose(): void }[] = [];
  let commandActions: { command: string; id: string }[] = [];
  const contexts = new Map<string, monaco.editor.IContextKey>();
  const lastValues = new Map<string, unknown>();
  const notComposing = editor.createContextKey<boolean>(`liteEditor.keybindingsReady.${unique}`, true);
  const sync = () => {
    const values: Record<string, unknown> = { ...codeContextKeys.value };
    const config = codeConfiguration.getConfiguration(undefined, { root: file().workspaceRoot ?? null, languageId: editor.getModel()?.getLanguageId() ?? '' });
    for (const source of codeKeybindingSources()) for (const binding of source.bindings) {
      const enablement = source.commands.find(item => item.command === binding.command)?.enablement;
      for (const match of `${binding.when ?? ''} ${enablement ?? ''}`.matchAll(/\bconfig\.([\w.-]+)/g)) {
        const setting = match[1]!;
        values[`config.${setting}`] = config.get(setting);
        if (setting === 'editor.acceptSuggestionOnEnter' && values[`config.${setting}`] === undefined)
          values[`config.${setting}`] = editor.getOption(monaco.editor.EditorOption.acceptSuggestionOnEnter);
      }
    }
    for (const [key, context] of contexts) {
      if (!(key in values)) {
        context.reset();
        contexts.delete(key);
        lastValues.delete(key);
      }
    }
    for (const [key, value] of Object.entries(values)) {
      if (lastValues.has(key) && lastValues.get(key) === value) continue;
      let context = contexts.get(key);
      if (!context) { context = editor.createContextKey(key, undefined); contexts.set(key, context); }
      context.set(value as monaco.editor.ContextKeyValue);
      lastValues.set(key, value);
    }
  };
  const rebuild = () => {
    actions.forEach(action => action.dispose()); actions = []; commandActions = [];
    if (disposed) return;
    sync();
    for (const source of codeKeybindingSources()) source.bindings.forEach((binding, index) => {
      if (!binding || typeof binding.command !== 'string' || !hasCodeCommand(binding.command)) return;
      const keybinding = toMonacoKeybinding(binding, platform);
      if (keybinding === undefined) return;
      const enablement = source.commands.find(item => item.command === binding.command)?.enablement;
      const condition = [binding.when, enablement, `liteEditor.keybindingsReady.${unique}`].filter(Boolean).map(value => `(${value})`).join(' && ');
      const actionId = `liteEditor.keybinding.${unique}.${source.id}.${index}`;
      let retired = false;
      const action = editor.addAction({ id: actionId, label: binding.command, keybindings: [keybinding],
        precondition: condition,
        run: async () => {
          if (disposed || composing || retired) return;
          const model = editor.getModel(), documentPath = file().path;
          await executeCodeCommandGuarded(uid, binding.command, 'args' in binding ? [binding.args] : [],
            () => !disposed && !composing && !retired && editor.getModel() === model && file().path === documentPath && editor.getAction(actionId)?.isSupported() === true);
        } });
      actions.push({ dispose() { retired = true; action.dispose(); } });
      commandActions.push({ command: binding.command, id: actionId });
    });
  };
  const stop = watch(codeKeybindingRevision, rebuild, { flush: 'sync' });
  const context = registerCodeKeybindingContext(uid, command => !disposed && !composing
    && commandActions.some(action => action.command === command && editor.getAction(action.id)?.isSupported() === true));
  const commandChanges = onDidChangeCodeCommands(rebuild);
  const stopContext = watchEffect(sync, { flush: 'sync' });
  const configChanges = codeConfiguration.onDidChangeConfiguration(sync);
  const languageChanges = editor.onDidChangeModelLanguage(sync);
  const optionChanges = editor.onDidChangeConfiguration(sync);
  const start = editor.onDidCompositionStart(() => { composing = true; notComposing.set(false); });
  const end = editor.onDidCompositionEnd(() => { composing = false; notComposing.set(true); });
  rebuild();
  return { dispose() {
    if (disposed) return; disposed = true;
    stop(); stopContext(); commandChanges.dispose(); configChanges.dispose(); languageChanges.dispose(); optionChanges.dispose(); start.dispose(); end.dispose();
    context.dispose(); actions.forEach(action => action.dispose()); contexts.forEach(context => context.reset()); notComposing.reset();
  } };
}
