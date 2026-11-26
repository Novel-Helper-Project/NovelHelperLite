import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  quickInput,
  quickInputItems,
  showCodeQuickPick,
  showCodeInputBox,
  createCodeQuickPick,
  createCodeInputBox,
  moveQuickInput,
  type QuickRequest,
} from '../src/services/codeQuickInput';
import {
  CancellationTokenSource,
  ThemeIcon,
  QuickInputButtons,
} from '../src/services/codeRuntimePrimitives';

const tick = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
afterEach(() => {
  while (quickInput.value) quickInput.value.cancel();
});
describe('Code QuickInput', () => {
  it('updates mutable pages and preserves original selected objects without selection feedback loops', async () => {
    const picker = createCodeQuickPick();
    const a = { label: 'A' },
      b = { label: 'B' };
    const selected = vi.fn(),
      accepted = vi.fn();
    picker.canSelectMany = true;
    picker.items = [a, b];
    picker.selectedItems = [a];
    picker.onDidChangeSelection(selected);
    picker.onDidAccept(accepted);
    picker.show();
    const request = quickInput.value!;
    request.choose(1);
    expect(selected).toHaveBeenLastCalledWith([a, b]);
    expect(picker.selectedItems[1]).toBe(b);
    picker.items = [b, a, { label: 'Next' }];
    expect(picker.selectedItems).toEqual([b, a]);
    picker.selectedItems = [b];
    expect(selected).toHaveBeenCalledTimes(1);
    expect(quickInput.value).toBe(request);
    picker.busy = true;
    await request.accept();
    expect(accepted).toHaveBeenCalledOnce();
    expect(quickInput.value).toBe(request);
    picker.dispose();
  });
  it('emits original title and item buttons, toggles state and respects enabled', async () => {
    const picker = createCodeQuickPick();
    const button = { iconPath: new ThemeIcon('eye'), toggle: { checked: false } };
    const item = { label: 'File', buttons: [button] };
    const title = vi.fn(),
      action = vi.fn();
    picker.buttons = [QuickInputButtons.Back, button];
    picker.items = [item];
    picker.onDidTriggerButton(title);
    picker.onDidTriggerItemButton(action);
    picker.show();
    const request = quickInput.value!;
    request.triggerButton(button);
    expect(title.mock.calls[0]![0]).toBe(button);
    expect(button.toggle.checked).toBe(true);
    request.triggerItemButton!(0, button);
    expect(action.mock.calls[0]![0]).toEqual({ item, button });
    expect(button.toggle.checked).toBe(false);
    picker.enabled = false;
    request.triggerButton(button);
    request.triggerItemButton!(0, button);
    request.choose(0);
    expect(title).toHaveBeenCalledOnce();
    expect(action).toHaveBeenCalledOnce();
    picker.dispose();
  });
  it('hides and resumes mutable inputs around nested prompts and never revives disposed inputs', async () => {
    const picker = createCodeQuickPick();
    const hidden = vi.fn(),
      accepted = vi.fn();
    picker.items = [{ label: 'Parent' }];
    picker.onDidHide(hidden);
    picker.onDidAccept(accepted);
    picker.show();
    const previous = quickInput.value!;
    const child = showCodeInputBox({ value: 'Child' });
    const queued = showCodeInputBox({ value: 'Queued' });
    expect(hidden).toHaveBeenCalledOnce();
    await previous.accept();
    expect(accepted).not.toHaveBeenCalled();
    quickInput.value!.cancel();
    await child;
    expect(quickInput.value!.value).toBe('Queued');
    picker.show();
    expect(await queued).toBeUndefined();
    expect(quickInput.value).toBe(previous);
    picker.dispose();
    picker.dispose();
    picker.show();
    await previous.accept();
    expect(quickInput.value).toBeNull();
    expect(hidden).toHaveBeenCalledTimes(2);
    expect(accepted).not.toHaveBeenCalled();
  });
  it('supports mutable validation and programmatic changes while disabled', async () => {
    const input = createCodeInputBox(),
      accepted = vi.fn(),
      values = vi.fn();
    input.onDidAccept(accepted);
    input.onDidChangeValue(values);
    input.show();
    const request = quickInput.value!;
    input.validationMessage = 'Error';
    await request.accept();
    expect(accepted).not.toHaveBeenCalled();
    input.validationMessage = { message: 'Warning', severity: 2 };
    input.busy = true;
    await request.accept();
    expect(accepted).toHaveBeenCalledOnce();
    input.enabled = false;
    request.change('User ignored');
    input.value = 'Loaded';
    expect(input.value).toBe('Loaded');
    expect(values).toHaveBeenCalledExactlyOnceWith('Loaded');
    await request.accept();
    expect(accepted).toHaveBeenCalledOnce();
    input.dispose();
    input.value = 'Late';
    expect(input.value).toBe('Loaded');
  });
  it('rejects promised item failures and advances to the next queued request', async () => {
    const result = showCodeQuickPick(Promise.reject(new Error('items failed')));
    const next = showCodeInputBox({ value: 'next', ignoreFocusOut: true, valueSelection: [1, 2] });
    await expect(result).rejects.toThrow('items failed');
    expect(quickInput.value).toMatchObject({
      value: 'next',
      ignoreFocusOut: true,
      valueSelection: [1, 2],
    });
    quickInput.value!.cancel();
    await next;
  });
  it('filters labels, descriptions and details and skips disabled items and separators', async () => {
    const selected = vi.fn();
    const result = showCodeQuickPick(
      [
        { label: 'Heading' },
        { label: 'Group', kind: -1 },
        { label: 'Format', description: 'anh.format', detail: '排版段落' },
        { label: 'Disabled', disabled: true },
      ],
      { matchOnDescription: true, matchOnDetail: true, onDidSelectItem: selected },
    );
    await tick();
    quickInput.value!.change('anh fmt');
    expect(
      quickInputItems(quickInput.value!)
        .filter((entry) => entry.item.kind !== -1)
        .map((entry) => entry.item.label),
    ).toEqual(['Format']);
    expect(selected).toHaveBeenLastCalledWith(expect.objectContaining({ label: 'Format' }));
    quickInput.value!.change('排版');
    await quickInput.value!.accept();
    expect(await result).toMatchObject({ label: 'Format' });
    const other = showCodeQuickPick([
      { label: 'Disabled', disabled: true },
      { label: 'Group', kind: -1 },
      { label: 'First' },
      { label: 'Last' },
    ]);
    await tick();
    moveQuickInput(1);
    expect(quickInput.value!.active).toBe(3);
    moveQuickInput(1);
    expect(quickInput.value!.active).toBe(2);
    quickInput.value!.cancel();
    expect(await other).toBeUndefined();
  });
  it('returns original multiple selection objects, retaining selected hidden items', async () => {
    const a = { label: 'A', picked: true },
      b = { label: 'B' };
    const result = showCodeQuickPick([a, b], { canPickMany: true });
    await tick();
    quickInput.value!.choose(1);
    quickInput.value!.change('B');
    await quickInput.value!.accept();
    expect(await result).toEqual([a, b]);
  });
  it('cancels queued and active requests and ignores a late item promise', async () => {
    const source = new CancellationTokenSource();
    const first = showCodeInputBox();
    let provide!: (items: string[]) => void;
    const second = showCodeQuickPick(
      new Promise<string[]>((resolve) => {
        provide = resolve;
      }),
      {},
      source.token,
    );
    const third = showCodeQuickPick(['third']);
    source.cancel();
    expect(await second).toBeUndefined();
    quickInput.value!.cancel();
    expect(await first).toBeUndefined();
    provide(['late']);
    await tick();
    expect(quickInput.value!.items[0]?.label).toBe('third');
    await quickInput.value!.accept();
    expect(await third).toBe('third');
    source.dispose();
  });
  it('allows updates to the exact queued picker without touching the current input', async () => {
    const first = showCodeInputBox({ value: 'keep' });
    let picker: QuickRequest | undefined;
    const second = showCodeQuickPick(['old'], {}, undefined, (request) => {
      picker = request;
    });
    await tick();
    picker!.replaceItems!(['new']);
    expect(quickInput.value!.value).toBe('keep');
    quickInput.value!.cancel();
    await first;
    await quickInput.value!.accept();
    expect(await second).toBe('new');
  });
  it('rejects stale validation and permits warning-level input', async () => {
    let old!: (message: string) => void;
    const result = showCodeInputBox({
      validateInput: (value) =>
        value === 'old'
          ? new Promise<string>((resolve) => {
              old = resolve;
            })
          : value === 'bad'
            ? 'Invalid'
            : { message: 'Warning', severity: 2 },
    });
    const request = quickInput.value!;
    request.change('old');
    request.change('new');
    await tick();
    old('Stale');
    await tick();
    expect(request.error).toBe('Warning');
    request.change('bad');
    await request.accept();
    expect(quickInput.value).toBe(request);
    request.change('new');
    await request.accept();
    expect(await result).toBe('new');
  });
});
