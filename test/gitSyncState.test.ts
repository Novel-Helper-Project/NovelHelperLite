import { describe, expect, it } from 'vitest';
import { countAheadBehind } from '../src/services/gitSync';

describe('Git safe sync state', () => {
  it('classifies ahead, behind and diverged histories', () => {
    expect(countAheadBehind(['local', 'base'], ['base'])).toEqual({ ahead: 1, behind: 0, diverged: false });
    expect(countAheadBehind(['base'], ['remote', 'base'])).toEqual({ ahead: 0, behind: 1, diverged: false });
    expect(countAheadBehind(['local', 'base'], ['remote', 'base'])).toEqual({ ahead: 1, behind: 1, diverged: true });
  });
});
