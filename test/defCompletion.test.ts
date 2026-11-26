import { describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
const registrations = vi.hoisted(() => [] as { provider: vscode.CompletionItemProvider; dispose: ReturnType<typeof vi.fn> }[]);
vi.mock('vscode', async () => {
  const { Range } = await import('@anh/compat-core');
  const primitives = await import('../src/services/codeCompletionPrimitives');
  return { ...primitives, Range, languages: { registerCompletionItemProvider: (_selector: unknown, provider: vscode.CompletionItemProvider) => {
    const registration = { provider, dispose: vi.fn() }; registrations.push(registration); return registration;
  } } };
});
import { Position } from '@anh/compat-core';
import { registerDefCompletions } from '../../andrea-novel-helper/src/language/defCompletion';

describe('original Code definition snippets', () => {
  it('replaces the full ampersand prefix for six bilingual declaration snippets and unregisters them', () => {
    const context = { subscriptions: [] as vscode.Disposable[] }; registerDefCompletions(context as vscode.ExtensionContext);
    const registration = registrations.at(-1)!;
    for (const text of ['&', '&D', '&De', '&Def Sub', '&主', '  &Def']) {
      const doc = { lineAt: () => ({ text }) } as unknown as vscode.TextDocument;
      const result = registration.provider.provideCompletionItems(doc, new Position(0, text.length), {} as vscode.CancellationToken, { triggerKind: 0, triggerCharacter: undefined }) as vscode.CompletionItem[];
      expect(result).toHaveLength(6);
      expect(result[0]).toMatchObject({ label: '&Def Title', insertText: { value: '&Def Title = ${1}' }, range: { start: { line: 0, character: text.indexOf('&') }, end: { line: 0, character: text.length } } });
      expect(result.at(-1)).toMatchObject({ label: '&Def 分类', insertText: { value: '&Def 分类 = ${1}' } });
    }
    context.subscriptions.forEach(item => item.dispose()); expect(registration.dispose).toHaveBeenCalledOnce();
  });
  it('offers declarations on a blank line while leaving role text, wiki links and assigned values alone', () => {
    registerDefCompletions({ subscriptions: [] } as unknown as vscode.ExtensionContext);
    const provider = registrations.at(-1)!.provider;
    for (const [text, expected] of [['', 6], ['  ', 6], ['安娜', 0], ['[[章节#标题', 0], ['&Def Title = 新标题', 0], ['正文 &D', 0]] as const) {
      const doc = { lineAt: () => ({ text }) } as unknown as vscode.TextDocument;
      const result = provider.provideCompletionItems(doc, new Position(0, text.length), {} as vscode.CancellationToken, { triggerKind: 0, triggerCharacter: undefined }) as vscode.CompletionItem[];
      expect(result?.length ?? 0).toBe(expected);
    }
  });
});
