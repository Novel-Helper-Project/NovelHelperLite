import { describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { Position, Range } from '@anh/compat-core';
const bridge = vi.hoisted(() => ({ execute: vi.fn(), get: vi.fn(), token: {} }));
vi.mock('monaco-editor', () => ({
  Position: class {
    constructor(public lineNumber: number, public column: number) {}
  },
  Range: class {
    constructor(public startLineNumber: number, public startColumn: number,
      public endLineNumber: number, public endColumn: number) {}
  },
}));
vi.mock('monaco-editor/esm/vs/editor/standalone/browser/standaloneServices.js', () => ({
  StandaloneServices: { get: bridge.get },
}));
vi.mock('monaco-editor/esm/vs/platform/commands/common/commands.js', () => ({
  ICommandService: bridge.token,
}));
import { showCodeReferences, executeMonacoBuiltinCommand } from '../src/services/codeReferenceCommands';

const uri = (value: string) => ({ toString: () => value }) as vscode.Uri;
function fixture() {
  const source = uri('file:///book/source.md'), target = uri('file:///book/target.md');
  const sourceModel = uri('inmemory://models/source'), targetModel = uri('inmemory://models/target');
  const locations = [1, 4].map(line => ({ uri: target, range: new Range(line, 2, line, 5) }));
  const host = {
    resolve: vi.fn((resource: vscode.Uri) => Promise.resolve(resource === target ? targetModel : undefined)),
    show: vi.fn(() => Promise.resolve(sourceModel)),
    execute: vi.fn<(id: string, ...args: unknown[]) => Promise<string>>(() => Promise.resolve('shown')),
    isCurrent: () => true,
  };
  return { source, target, sourceModel, targetModel, locations, host };
}
describe('standard reference command bridge', () => {
  it('resolves duplicate targets once and dispatches actual model URIs and one-based ranges', async () => {
    const f = fixture(), position = new Position(3, 2);
    expect(await showCodeReferences(f.source, position, f.locations, f.host)).toBe('shown');
    expect(f.host.resolve).toHaveBeenCalledExactlyOnceWith(f.target);
    expect(f.host.show).toHaveBeenCalledWith(f.source, position);
    expect(f.host.execute).toHaveBeenCalledWith('editor.action.showReferences', f.sourceModel,
      { lineNumber: 4, column: 3 }, [1, 4].map(line => ({ uri: f.targetModel,
        range: { startLineNumber: line + 1, startColumn: 3, endLineNumber: line + 1, endColumn: 6 } })));
  });
  it('omits unresolved targets and leaves valid targets available', async () => {
    const f = fixture();
    await showCodeReferences(f.source, new Position(0, 0), [
      ...f.locations, { uri: uri('file:///missing'), range: new Range(0, 0, 0, 1) },
    ], f.host);
    expect(f.host.execute.mock.calls[0]?.[3]).toHaveLength(2);
  });
  it.each(['resolve', 'show'] as const)('abandons references after a workspace switch during %s', async stage => {
    const f = fixture();
    let current = true;
    f.host.isCurrent = () => current;
    f.host[stage].mockImplementationOnce(() => { current = false; return Promise.resolve(f.targetModel); });
    await showCodeReferences(f.source, new Position(0, 0), f.locations, f.host);
    expect(f.host.execute).not.toHaveBeenCalled();
    if (stage === 'resolve') expect(f.host.show).not.toHaveBeenCalled();
  });
  it('passes multiple arguments to Monaco command service without wrapping them in one payload', async () => {
    bridge.get.mockReturnValue({ executeCommand: bridge.execute });
    bridge.execute.mockResolvedValue('opened');
    const args = [uri('inmemory://source'), { lineNumber: 1, column: 1 }, []];
    expect(await executeMonacoBuiltinCommand('editor.action.showReferences', ...args)).toBe('opened');
    expect(bridge.get).toHaveBeenCalledWith(bridge.token);
    expect(bridge.execute).toHaveBeenCalledWith('editor.action.showReferences', ...args);
  });
});
