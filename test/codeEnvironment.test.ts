import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as vscode from 'vscode';
import { URI } from 'monaco-editor/esm/vs/base/common/uri.js';
const host = vi.hoisted(() => ({ native: false, open: vi.fn() }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => host.native }, registerPlugin: () => ({ open: host.open }),
}));
import { openCodeExternal } from '../src/services/codeEnvironment';
afterEach(() => { host.native = false; host.open.mockReset(); vi.unstubAllGlobals(); });
const uri = (value: string) => URI.parse(value) as unknown as vscode.Uri;
describe('standard external navigation', () => {
  it('uses Android native navigation and reports OS failures without a browser fallback', async () => {
    host.native = true; host.open.mockResolvedValueOnce({ opened: true }).mockResolvedValueOnce({ opened: false }).mockRejectedValueOnce(new Error('unavailable'));
    expect(await openCodeExternal(uri('https://anh.sirrus.cc/'))).toBe(true);
    expect(host.open).toHaveBeenCalledWith({ url: 'https://anh.sirrus.cc/' });
    expect(await openCodeExternal(uri('mailto:author@example.org'))).toBe(false);
    expect(await openCodeExternal(uri('tel:1234'))).toBe(false);
  });
  it('opens a Web tab, removes its opener and reports popup blocking', async () => {
    const view = { opener: {} }, open = vi.fn().mockReturnValueOnce(view).mockReturnValueOnce(null);
    vi.stubGlobal('window', { open });
    expect(await openCodeExternal(uri('https://wiki.sirrus.cc/AndreaNovelHelper/'))).toBe(true);
    expect(view.opener).toBeNull(); expect(open).toHaveBeenCalledWith('https://wiki.sirrus.cc/AndreaNovelHelper/', '_blank');
    expect(await openCodeExternal(uri('https://example.org/'))).toBe(false);
  });
  it.each(['javascript:alert(1)', 'data:text/html,x', 'file:///book/a.md', 'command:removeAll', 'https:/missing-host'])('does not launch unsupported targets %s', async value => {
    host.native = true; expect(await openCodeExternal(uri(value))).toBe(false); expect(host.open).not.toHaveBeenCalled();
  });
});
