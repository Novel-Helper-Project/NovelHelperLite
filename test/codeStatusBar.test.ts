import { afterEach, describe, expect, it, vi } from 'vitest';
import { computed } from 'vue';
import {
  createCodeStatusBarItem,
  setCodeStatusBarMessage,
  statusBarItems,
} from '../src/services/codeStatusBar';

afterEach(() => {
  for (const item of [...statusBarItems.value]) item.dispose();
  vi.useRealTimers();
});

describe('Code status bar lifecycle', () => {
  it('updates reactive items and never revives a disposed extension item', () => {
    const item = createCodeStatusBarItem('extension.layout', 2, 100);
    const visibleText = computed(() =>
      statusBarItems.value.filter((value) => value.visible).map((value) => value.text),
    );
    expect(visibleText.value).toEqual([]);
    item.text = '版式';
    item.command = { command: 'andrea.quickSettings', title: '设置', arguments: ['typeset'] };
    item.show();
    expect(visibleText.value).toEqual(['版式']);
    item.text = '已更新';
    expect(visibleText.value).toEqual(['已更新']);
    expect(statusBarItems.value[0]).toMatchObject({
      alignment: 2,
      priority: 100,
      command: item.command,
    });
    item.hide();
    expect(visibleText.value).toEqual([]);
    item.show();
    item.dispose();
    item.show();
    expect(visibleText.value).toEqual([]);
    expect(statusBarItems.value).toEqual([]);
  });

  it('restores older messages after timeouts, including out-of-order disposal', () => {
    vi.useFakeTimers();
    const older = setCodeStatusBarMessage('后台同步');
    const middle = setCodeStatusBarMessage('保存中');
    const latest = setCodeStatusBarMessage('保存完成', 500);
    expect(statusBarItems.value[0]?.text).toBe('保存完成');
    middle.dispose();
    expect(statusBarItems.value[0]?.text).toBe('保存完成');
    vi.advanceTimersByTime(500);
    expect(statusBarItems.value[0]?.text).toBe('后台同步');
    latest.dispose();
    older.dispose();
    expect(statusBarItems.value).toEqual([]);
  });

  it('cleans messages on both fulfilled and rejected completion without leaking rejections', async () => {
    setCodeStatusBarMessage('成功', Promise.resolve());
    await Promise.resolve();
    expect(statusBarItems.value).toEqual([]);
    setCodeStatusBarMessage('失败', Promise.reject(new Error('sync failed')));
    await Promise.resolve();
    expect(statusBarItems.value).toEqual([]);
  });
});
