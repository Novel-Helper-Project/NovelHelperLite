 
import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ enabled: false }));
vi.mock('../src/services/codeApi', () => ({
  Uri: { file: (path: string) => ({ fsPath: path }) },
  workspace: { getConfiguration: () => ({ get: () => state.enabled }) },
}));
import { createPortableLookupKeyGeneration } from '@anh/compat-core/lookup-keys';
beforeEach(() => { state.enabled = false; });

describe('Code-owned optional lookup providers', () => {
  it('keeps local generation offline until the original setting is explicitly enabled', async () => {
    const translate = vi.fn().mockResolvedValue('Sakura');
    const provider = createPortableLookupKeyGeneration({ translate });
    expect(await provider.getRequestedLookupKeyCandidates({ name: '张三' }, 'pinyin')).toContainEqual(expect.objectContaining({ value: 'zs' }));
    expect(await provider.getRequestedLookupKeyCandidates({ name: 'サクラ' }, 'romanized')).toContainEqual(expect.objectContaining({ value: 'sakura' }));
    expect(translate).not.toHaveBeenCalled();
    state.enabled = true;
    await provider.getRequestedLookupKeyCandidates({ name: 'Alice' }, 'romanized');
    await provider.getRequestedLookupKeyCandidates({ name: '张三' }, 'pinyin');
    expect(translate).not.toHaveBeenCalled();
  });
  it('uses original prompts, groups and request options; limits and deduplicates candidates', async () => {
    state.enabled = true;
    const translate = vi.fn().mockResolvedValueOnce('1. Chang San\n- CHANG SAN\n+ Zhang San\nIgnored Fourth').mockResolvedValueOnce('Yamada Taro');
    const controller = new AbortController();
    const values = await createPortableLookupKeyGeneration({ translate }).getRequestedLookupKeyCandidates({ name: '张三' }, 'romanized', '/roles.ojson5', { signal: controller.signal });
    expect(translate).toHaveBeenCalledTimes(2);
    expect(translate.mock.calls[0]![0]).toContain('姓名：张三'); expect(translate.mock.calls[1]![0]).toContain('按日文姓名处理');
    expect(translate.mock.calls[0]!.slice(1)).toEqual(['英文（仅输出拉丁字母转写）', { requireEnabled: false, signal: controller.signal }]);
    expect(values).toContainEqual(expect.objectContaining({ group: '智能转写', value: 'chang san' }));
    expect(values).toContainEqual(expect.objectContaining({ group: '日语读音推定 · LLM', value: 'yamada taro' }));
    expect(values.some(value => value.value.includes('ignored'))).toBe(false);
    expect(values.filter(value => value.group === '智能转写' && value.value === 'chang san')).toHaveLength(1);
  });
  it('requests kana once, supports native readings, and falls back locally on optional failure', async () => {
    state.enabled = true;
    const translate = vi.fn().mockRejectedValue(new Error('offline'));
    const japanese = vi.fn().mockResolvedValue([{ group: 'native', value: 'native-name', label: 'native', detail: '' }]);
    const provider = createPortableLookupKeyGeneration({ translate, japanese });
    const values = await provider.getRequestedLookupKeyCandidates({ name: 'サクラ' }, 'romanized');
    expect(translate).toHaveBeenCalledOnce(); expect(japanese).toHaveBeenCalledOnce();
    expect(values).toContainEqual(expect.objectContaining({ value: 'sakura' }));
    expect(values).toContainEqual(expect.objectContaining({ value: 'native-name' }));
  });
  it.each(['signal', 'workspace'] as const)('rejects late provider results after %s cancellation', async kind => {
    state.enabled = true; let resolve!: (value: string) => void, current = true;
    const translate = vi.fn(() => new Promise<string>(done => { resolve = done; }));
    const controller = new AbortController();
    const operation = createPortableLookupKeyGeneration({ translate, isCurrent: () => current }).getRequestedLookupKeyCandidates({ name: 'サクラ' }, 'romanized', undefined, { signal: controller.signal });
    if (kind === 'signal') controller.abort(); else current = false;
    resolve('late'); await expect(operation).rejects.toMatchObject({ name: 'AbortError' });
    expect(translate).toHaveBeenCalledOnce();
  });
  it('never swallows provider AbortError as an offline fallback', async () => {
    state.enabled = true;
    const translate = vi.fn().mockRejectedValue(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
    await expect(createPortableLookupKeyGeneration({ translate }).getRequestedLookupKeyCandidates({ name: '张三' }, 'romanized')).rejects.toMatchObject({ name: 'AbortError' });
    expect(translate).toHaveBeenCalledOnce();
  });
});
