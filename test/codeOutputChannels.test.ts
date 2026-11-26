import { afterEach, describe, expect, it } from 'vitest';
import { activeOutputChannel, createCodeOutputChannel, outputChannels, outputFocusRequest, outputVisible, toggleCodeOutput } from '../src/services/codeOutputChannels';
afterEach(() => { for (const channel of [...outputChannels.value]) channel.dispose(); outputVisible.value = false; });
describe('standard OutputChannel', () => {
  it('keeps separate bounded streams and honors focus, clear, hide, and disposal', () => {
    const a = createCodeOutputChannel('ANH'), b = createCodeOutputChannel('Extension');
    a.append('hello'); a.appendLine(' world');
    expect(outputChannels.value[0]?.text).toBe('hello world\n');
    const focus = outputFocusRequest.value;
    a.show(true); expect(outputFocusRequest.value).toBe(focus);
    b.show(); expect(outputFocusRequest.value).toBe(focus + 1);
    a.hide(); expect(outputVisible.value).toBe(true);
    b.replace('x'.repeat(600000)); expect(activeOutputChannel.value?.text.length).toBe(512 * 1024);
    b.clear(); expect(activeOutputChannel.value?.text).toBe('');
    b.dispose(); expect(activeOutputChannel.value?.name).toBe('ANH');
    a.dispose(); a.appendLine('late'); a.show();
    expect(outputChannels.value).toEqual([]); expect(outputVisible.value).toBe(false);
  });
  it('can toggle output without channels and rejects a fake LogOutputChannel', () => {
    toggleCodeOutput(); expect(outputVisible.value).toBe(true);
    expect(() => createCodeOutputChannel('x', { log: true } as unknown as string)).toThrow(/not supported/);
    expect(() => createCodeOutputChannel(' ')).toThrow();
  });
});
