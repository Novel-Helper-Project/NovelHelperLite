import { afterEach, expect, it } from 'vitest';
import { bindCodeWindowState, getCodeWindowState, onDidChangeCodeWindowState, updateCodeWindowState } from '../src/services/codeWindowState';

afterEach(() => updateCodeWindowState(true));

it('reports focus and visibility once per change and detaches all browser listeners', () => {
  const target = new EventTarget();
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible', focused: true, hasFocus() { return this.focused; } });
  const seen: unknown[] = [];
  const listener = onDidChangeCodeWindowState(state => seen.push(state));
  const binding = bindCodeWindowState(target as unknown as Window, page as unknown as Document);
  expect(getCodeWindowState()).toEqual({ focused: true, active: true });
  target.dispatchEvent(new Event('blur'));
  target.dispatchEvent(new Event('blur'));
  expect(seen).toEqual([{ focused: false, active: true }]);
  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
  expect(getCodeWindowState()).toEqual({ focused: false, active: false });
  page.visibilityState = 'visible';
  page.focused = false;
  page.dispatchEvent(new Event('visibilitychange'));
  expect(getCodeWindowState()).toEqual({ focused: false, active: true });
  page.focused = true;
  target.dispatchEvent(new Event('focus'));
  expect(getCodeWindowState()).toEqual({ focused: true, active: true });
  binding.dispose();
  const count = seen.length;
  target.dispatchEvent(new Event('blur'));
  page.visibilityState = 'hidden';
  page.dispatchEvent(new Event('visibilitychange'));
  expect(seen).toHaveLength(count);
  listener.dispose();
});
