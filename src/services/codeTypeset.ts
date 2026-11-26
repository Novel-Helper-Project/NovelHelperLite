import * as monaco from 'monaco-editor';
import {
  planTypesetEnter,
  resolveTypesetSettings,
  TYPESET_SETTING_KEYS,
  isTypesetProseContext,
} from '@anh/compat-core';
import { codeConfiguration } from './codeConfiguration';
import { attachCodeEditor, executeCodeCommand, hasCodeCommand, onDidChangeCodeCommands } from './codeApi';
import type { OpenFile } from 'src/stores/workspace';
import { editorInstanceId } from './editorTabIdentity';
import { isCodeKeybindingEnabled } from './codeKeybindings';

const enterHandlers = new Map<number, () => void>();
export function runTypesetCommand(uid: number, command: 'normalize' | 'addBlanks' | 'enter') {
  if (command === 'enter') {
    const enter = enterHandlers.get(uid);
    if (!enter) return Promise.reject(new Error('请先切换到文本编辑器'));
    enter();
    return Promise.resolve();
  }
  return executeCodeCommand(
    uid,
    command === 'normalize' ? 'andrea.formatDocument' : 'andrea.formatDocument.addBlanks',
  );
}
export function registerCodeTypeset(
  editor: monaco.editor.IStandaloneCodeEditor,
  file: () => OpenFile,
) {
  const uid = editorInstanceId(file());
  const bridge = attachCodeEditor(editor, file);
  let composing = false,
    disposed = false,
    compositionVersion = -1;
  let compositionText = '',
    compositionOffset = -1;
  let imeTimer: ReturnType<typeof setTimeout> | undefined;
  const getSettings = () => {
    const model = editor.getModel();
    const cfg = codeConfiguration.getConfiguration(undefined, {
      root: file().workspaceRoot ?? null,
      languageId: model?.getLanguageId() ?? '',
    });
    return resolveTypesetSettings(
      Object.fromEntries(
        [
          ...TYPESET_SETTING_KEYS,
          'AndreaNovelHelper.workspaceDisabled',
          'editor.tabSize',
          'editor.insertSpaces',
        ].map((key) => [key, cfg.get(key)]),
      ),
      model?.getOptions(),
    );
  };
  const prose = () => /\.(md|markdown|txt)$/i.test(file().name);
  const compositionContext = editor.createContextKey<boolean>('anhTypesetNotComposing', true);
  const proseContext = editor.createContextKey('anhTypesetProse', prose());
  const applyEnter = (): boolean => {
    const model = editor.getModel(),
      selections = editor.getSelections();
    if (
      !model ||
      !selections ||
      !hasCodeCommand('andrea.smartEnter') ||
      composing ||
      !prose() ||
      editor.getOption(monaco.editor.EditorOption.readOnly)
    )
      return false;
    const plan = planTypesetEnter(
      model.getValue(),
      selections.map((s) => ({
        anchor: model.getOffsetAt(s.getSelectionStart()),
        active: model.getOffsetAt(s.getPosition()),
      })),
      getSettings(),
      model.getLanguageId() === 'markdown',
      model.getEOL?.() === '\r\n' ? '\r\n' : '\n',
    );
    if (!plan) return false;
    if (plan.edits.length) {
      editor.pushUndoStop();
      const ok = editor.executeEdits(
        'andrea.smartEnter',
        plan.edits.map((edit) => ({
          range: monaco.Range.fromPositions(
            model.getPositionAt(edit.start),
            model.getPositionAt(edit.end),
          ),
          text: edit.text,
        })),
      );
      if (!ok) return false;
    }
    editor.setSelections(
      plan.cursors.map((offset) => {
        const p = model.getPositionAt(offset);
        return new monaco.Selection(p.lineNumber, p.column, p.lineNumber, p.column);
      }),
    );
    if (plan.edits.length) editor.pushUndoStop();
    return true;
  };
  const enter = () => {
    if (!applyEnter()) editor.trigger('anh-typeset', 'type', { text: '\n' });
    editor.focus();
  };
  enterHandlers.set(uid, enter);
  const action = editor.addAction({
    id: `anh.smartEnter.${uid}`,
    label: '智慧切段',
    precondition:
      'editorTextFocus && anhTypesetProse && anhTypesetNotComposing && !suggestWidgetVisible && !inlineSuggestionVisible && !inSnippetMode && !editorReadonly && !editorHasSelection',
    run: () => {
      if (!composing) enter();
    },
  });
  const start = editor.onDidCompositionStart(() => {
    composing = true;
    compositionContext.set(false);
    const model = editor.getModel(),
      selection = editor.getSelection();
    compositionVersion = model?.getVersionId() ?? -1;
    compositionText = model?.getValue() ?? '';
    compositionOffset =
      model && selection?.isEmpty() ? model.getOffsetAt(selection.getPosition()) : -1;
    if (imeTimer) clearTimeout(imeTimer);
  });
  const end = editor.onDidCompositionEnd(() => {
    composing = false;
    compositionContext.set(true);
    const model = editor.getModel(),
      selection = editor.getSelection(),
      settings = getSettings();
    if (
      !model ||
      !selection?.isEmpty() ||
      !prose() ||
      !settings.enabled ||
      !hasCodeCommand('andrea.smartEnter') ||
      !settings.enableAutoPairs ||
      !settings.enableChineseIMEFix ||
      model.getVersionId() === compositionVersion
    )
      return;
    const version = model.getVersionId(),
      offset = model.getOffsetAt(selection.getPosition());
    const pair = settings.pairs.find(
      (pair) =>
        /[“‘「『《〈（]/.test(pair.open) &&
        model.getValue().slice(offset - pair.open.length, offset) === pair.open,
    );
    if (
      !pair ||
      compositionOffset < 0 ||
      offset !== compositionOffset + pair.open.length ||
      model.getValue() !==
        compositionText.slice(0, compositionOffset) +
          pair.open +
          compositionText.slice(compositionOffset) ||
      model.getValue().startsWith(pair.close, offset) ||
      !isTypesetProseContext(model.getValue(), offset, model.getLanguageId() === 'markdown')
    )
      return;
    imeTimer = setTimeout(() => {
      if (
        disposed ||
        !hasCodeCommand('andrea.smartEnter') ||
        composing ||
        editor.getOption(monaco.editor.EditorOption.readOnly) ||
        editor.getModel() !== model ||
        model.isDisposed() ||
        model.getVersionId() !== version ||
        !editor.getSelection()?.equalsSelection(selection)
      )
        return;
      // Complete a committed quote in the model; never simulate keys in an Android IME.
      editor.pushUndoStop();
      editor.executeEdits('andrea.imePair', [{ range: selection, text: pair.close }], [selection]);
      editor.pushUndoStop();
    }, settings.chineseIMEDelay);
  });
  const dom = editor.getDomNode();
  const beforeInput = (event: Event) => {
    const input = event as InputEvent;
    if (input.defaultPrevented || !input.cancelable || input.isComposing || composing) return;
    if (
      (input.inputType === 'insertParagraph' || input.inputType === 'insertLineBreak') && isCodeKeybindingEnabled(uid, 'andrea.smartEnter') &&
      applyEnter()
    ) {
      input.preventDefault();
      input.stopImmediatePropagation();
    }
    if (input.inputType === 'insertText' && input.data?.length === 1 && prose()) {
      const model = editor.getModel(),
        selections = editor.getSelections(),
        settings = getSettings();
      if (
        !model ||
        !hasCodeCommand('andrea.smartEnter') ||
        !selections?.length ||
        !settings.enabled ||
        !settings.enableAutoPairs ||
        editor.getOption(monaco.editor.EditorOption.readOnly)
      )
        return;
      if (
        selections.some(
          (s) =>
            !isTypesetProseContext(
              model.getValue(),
              model.getOffsetAt(s.getPosition()),
              model.getLanguageId() === 'markdown',
            ),
        )
      )
        return;
      if (
        settings.pairs.some((pair) => pair.close === input.data) &&
        selections.every(
          (s) =>
            s.isEmpty() &&
            model.getValue().startsWith(input.data!, model.getOffsetAt(s.getPosition())),
        )
      ) {
        editor.setSelections(
          selections.map((s) => {
            const p = s.getPosition();
            return new monaco.Selection(p.lineNumber, p.column + 1, p.lineNumber, p.column + 1);
          }),
        );
        input.preventDefault();
        input.stopImmediatePropagation();
        return;
      }
      const pair = settings.pairs.find((pair) => pair.open === input.data);
      if (
        !pair ||
        selections.some(
          (s) =>
            !s.isEmpty() ||
            model
              .getValue()
              .slice(
                model.getOffsetAt(s.getPosition()),
                model.getOffsetAt(s.getPosition()) + pair.close.length,
              ) === pair.close,
        )
      )
        return;
      if (
        selections.some(
          (s) =>
            /[\p{L}\p{N}]/u.test(model.getValue().charAt(model.getOffsetAt(s.getPosition()))) ||
            (/['"]/.test(pair.open) &&
              /[\p{L}\p{N}]/u.test(
                model.getValue().charAt(model.getOffsetAt(s.getPosition()) - 1),
              )),
        )
      )
        return;
      const edits = selections.map((s) => ({ range: s, text: pair.open + pair.close }));
      editor.pushUndoStop();
      const ok = editor.executeEdits('andrea.autoPairs', edits, (undoEdits) =>
        undoEdits.map(
          (edit) =>
            new monaco.Selection(
              edit.range.startLineNumber,
              edit.range.startColumn + pair.open.length,
              edit.range.startLineNumber,
              edit.range.startColumn + pair.open.length,
            ),
        ),
      );
      if (ok) {
        input.preventDefault();
        input.stopImmediatePropagation();
      }
      editor.pushUndoStop();
    }
  };
  dom?.addEventListener('beforeinput', beforeInput, true);
  const applyOptions = () => {
    proseContext.set(prose());
    if (!prose()) return;
    const settings = getSettings();
    if (!hasCodeCommand('andrea.smartEnter')) {
      editor.updateOptions({ autoClosingBrackets: 'languageDefined', autoClosingQuotes: 'languageDefined' });
      return;
    }
    // Monaco's native pair engine handles ordinary typing/paste/selection safely.
    editor.updateOptions({
      autoClosingBrackets:
        settings.enabled && settings.enableAutoPairs ? 'languageDefined' : 'never',
      autoClosingQuotes: settings.enabled && settings.enableAutoPairs ? 'languageDefined' : 'never',
    });
  };
  applyOptions();
  const commandsChanged = onDidChangeCodeCommands(applyOptions);
  const config = codeConfiguration.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration('andrea.typeset', { root: file().workspaceRoot ?? null }))
      applyOptions();
  });
  void codeConfiguration
    .load(file().workspaceRoot ?? null)
    .then(() => {
      if (!disposed) applyOptions();
    })
    .catch((error) => console.error('排版设置加载失败', error));
  return {
    dispose() {
      disposed = true;
      if (imeTimer) clearTimeout(imeTimer);
      bridge.dispose();
      action.dispose();
      start.dispose();
      end.dispose();
      config.dispose();
      commandsChanged.dispose();
      compositionContext.reset();
      proseContext.reset();
      dom?.removeEventListener('beforeinput', beforeInput, true);
      if (enterHandlers.get(uid) === enter) enterHandlers.delete(uid);
    },
  };
}
