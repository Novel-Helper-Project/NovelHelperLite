import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WRITING_COUNTING_OPTIONS, StableWritingCounter, readWritingCountingOptions,
  summarizeWritingChanges, addWritingSpeedBucket,
} from '@anh/compat-core';
import { recordWritingEdit, pendingWritingEdits, acknowledgeWritingEdits, discardWritingEdits } from '../src/services/fileTracking';

const options = { ...DEFAULT_WRITING_COUNTING_OPTIONS, imeDebounceMs: 350 };
const uid = 710001;
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1000); });
afterEach(() => { discardWritingEdits(uid); vi.useRealTimers(); });

describe('Code stable writing activity', () => {
  it('settles IME composition and English word growth as stable words instead of raw character edits', () => {
    recordWritingEdit(uid, '', 'n');
    vi.advanceTimersByTime(50);
    recordWritingEdit(uid, 'n', 'ni');
    vi.advanceTimersByTime(50);
    recordWritingEdit(uid, 'ni', '你');
    vi.advanceTimersByTime(350);
    expect(pendingWritingEdits(uid).reduce((sum, edit) => sum + edit.added, 0)).toBe(1);
    acknowledgeWritingEdits(uid, pendingWritingEdits(uid).length);
    let text = '你';
    for (const character of ' hello') {
      vi.advanceTimersByTime(400);
      recordWritingEdit(uid, text, text + character);
      text += character;
    }
    const edits = pendingWritingEdits(uid);
    expect(edits.reduce((sum, edit) => sum + edit.added, 0)).toBe(1);
    expect(edits.reduce((sum, edit) => sum + edit.deleted, 0)).toBe(0);
  });

  it('keeps a save snapshot immutable while subsequent edits form the next batch and retries retain it', () => {
    recordWritingEdit(uid, '', '一');
    const first = pendingWritingEdits(uid);
    recordWritingEdit(uid, '一', '一二');
    vi.advanceTimersByTime(350);
    expect(first.map(edit => edit.added)).toEqual([1]);
    const all = pendingWritingEdits(uid);
    expect(all.map(edit => edit.added)).toEqual([1, 1]);
    // A failed save does not acknowledge the queue; retry sees the same objects.
    expect(pendingWritingEdits(uid)[0]).toBe(first[0]);
    acknowledgeWritingEdits(uid, first.length);
    expect(pendingWritingEdits(uid).map(edit => edit.added)).toEqual([1]);
  });

  it('separates paste speed from counters, respects the legacy override and consumes zero-delta pastes', () => {
    const cfg = (values: Record<string, unknown>) => ({ get: <T>(key: string, fallback?: T) => (values[key] ?? fallback) as T });
    expect(readWritingCountingOptions(cfg({ includePaste: false, includePasteInSpeed: true, includePasteInAddedCounters: true })))
      .toMatchObject({ includePasteSpeed: false, includePasteCounters: false });
    const pasted = '你'.repeat(40);
    const counter = new StableWritingCounter('');
    counter.observe('', pasted, options);
    expect(counter.flush(options)).toMatchObject({ added: 40, deleted: 0, speedAdded: 0 });
    counter.observe(pasted, pasted + '好', options);
    expect(counter.flush(options)).toMatchObject({ added: 1, speedAdded: 1 });
    const same = new StableWritingCounter('hello');
    same.observe('hello', 'different_very_long_ASCII_word_for_paste', options);
    expect(same.flush(options)).toMatchObject({ added: 0, speedAdded: 0 });
    same.observe('different_very_long_ASCII_word_for_paste', 'different_very_long_ASCII_word_for_paste 你', options);
    expect(same.flush(options)).toMatchObject({ added: 1, speedAdded: 1 });
    expect(summarizeWritingChanges([{ text: '\n你好', rangeLength: 0 }], 32)).toEqual({ delta: 3, pasteDelta: 3 });
  });

  it('does not persist canceled composition or keep timers after a document closes', () => {
    recordWritingEdit(uid, '', 'n');
    vi.advanceTimersByTime(50);
    recordWritingEdit(uid, 'n', '');
    vi.advanceTimersByTime(350);
    expect(pendingWritingEdits(uid).reduce((sum, edit) => sum + edit.added + edit.deleted, 0)).toBe(0);
    recordWritingEdit(uid, '', '你');
    discardWritingEdits(uid);
    vi.runAllTimers();
    expect(pendingWritingEdits(uid)).toEqual([]);
    recordWritingEdit(uid, '已存在的文章', '已存在的文章好');
    expect(pendingWritingEdits(uid).reduce((sum, edit) => sum + edit.added, 0)).toBe(1);
  });

  it('adds only eligible speed to configured buckets and follows Code idle bucket creation rules', () => {
    const buckets: { start: number; end: number; charsAdded: number }[] = [];
    addWritingSpeedBucket(buckets, 1000, 0, 10000, false);
    expect(buckets).toEqual([]);
    addWritingSpeedBucket(buckets, 1000, 2, 10000, true);
    expect(buckets).toEqual([]);
    addWritingSpeedBucket(buckets, 1000, 2, 10000, false);
    addWritingSpeedBucket(buckets, 2000, 1, 10000, true);
    expect(buckets).toEqual([{ start: 0, end: 10000, charsAdded: 3 }]);
  });
  it('keeps distant small multi-cursor edits distinct instead of misclassifying their whole span as paste', () => {
    const punctuation = '。'.repeat(40);
    recordWritingEdit(uid, `你${punctuation}好`, `你新${punctuation}好新`, Date.now(), undefined,
      [{ text: '新', rangeLength: 0 }, { text: '新', rangeLength: 0 }]);
    expect(pendingWritingEdits(uid)).toEqual([
      expect.objectContaining({ added: 2, deleted: 0, speedAdded: 2 }),
    ]);
  });
});
