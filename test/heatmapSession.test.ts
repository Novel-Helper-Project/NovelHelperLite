/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- Model asynchronous data and dialog boundaries. */
import { describe, expect, it, vi } from 'vitest';
import { createCirclePackingSession, type CirclePackingSessionHost } from '../../andrea-novel-helper/src/compat-core/circlePackingSession';

const data = { roleReferences: { title: '角色引用分析', items: [] }, fileTimeline: { files: [], totalFiles: 0 } };
function deferred<T>() { let resolve!: (value: T) => void, reject!: (error: Error) => void; return { promise: new Promise<T>((yes, no) => { resolve = yes; reject = no; }), resolve, reject }; }
function fixture() {
  let retired = false;
  const sent: unknown[] = [], provider = { getCompleteDataset: vi.fn(async () => data), getRoleReferenceDataset: vi.fn(async () => data.roleReferences), getFileTimelineData: vi.fn(async () => data.fileTimeline), exportToJson: vi.fn(async () => JSON.stringify(data)) };
  const host: CirclePackingSessionHost = { assertCurrent() { if (retired) throw new Error('retired'); }, provider, saveJson: vi.fn(async () => true) };
  const session = createCirclePackingSession(host, value => sent.push(value));
  return { session, sent, host, provider, retire() { retired = true; }, send(method: string, requestId = 1) { session.receive({ command: 'executeCommand', args: ['AndreaNovelHelper.circlePacking.' + method], requestId }); } };
}
describe('Code-owned heatmap message session', () => {
  it('keeps all three original responses and associates their requests', async () => {
    const f = fixture(); f.send('getCompleteDataset', 1); await vi.waitFor(() => expect(f.sent).toHaveLength(1));
    f.send('getRoleReferenceData', 2); await vi.waitFor(() => expect(f.sent).toHaveLength(2));
    f.send('getFileTimelineData', 3); await vi.waitFor(() => expect(f.sent).toHaveLength(3));
    expect(f.sent).toEqual([{ command: 'circlePackingData', requestId: 1, data }, { command: 'roleReferenceData', requestId: 2, data: data.roleReferences }, { command: 'fileTimelineData', requestId: 3, data: data.fileTimeline }]); f.session.dispose();
  });
  it('coalesces refreshes while retaining the real in-flight read slot', async () => {
    const f = fixture(), first = deferred<typeof data>(), second = deferred<typeof data>();
    f.provider.getCompleteDataset.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    f.send('getCompleteDataset', 1); f.send('getCompleteDataset', 2); f.send('getCompleteDataset', 3); expect(f.provider.getCompleteDataset).toHaveBeenCalledOnce();
    first.resolve(data); await vi.waitFor(() => expect(f.provider.getCompleteDataset).toHaveBeenCalledTimes(2)); expect(f.sent).toEqual([]);
    second.resolve(data); await vi.waitFor(() => expect(f.sent).toEqual([{ command: 'circlePackingData', data, requestId: 3 }])); f.session.dispose();
  });
  it('suppresses superseded errors and permits retry after a current error', async () => {
    const f = fixture(), pending = deferred<typeof data>(); f.provider.getCompleteDataset.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('current failure'));
    f.send('getCompleteDataset', 1); f.send('getCompleteDataset', 2); pending.reject(new Error('old failure'));
    await vi.waitFor(() => expect(f.sent).toEqual([{ command: 'commandError', requestId: 2, error: 'current failure' }]));
    f.send('getCompleteDataset', 3); await vi.waitFor(() => expect(f.sent).toHaveLength(2)); expect(f.sent[1]).toMatchObject({ command: 'circlePackingData', requestId: 3 }); f.session.dispose();
  });
  it.each(['close', 'workspace'] as const)('never publishes late reads / errors after %s', async kind => {
    const f = fixture(), pending = deferred<typeof data>(); f.provider.getCompleteDataset.mockReturnValueOnce(pending.promise);
    f.send('getCompleteDataset'); if (kind === 'close') f.session.dispose(); else f.retire(); pending.reject(new Error('late failure'));
    await pending.promise.catch(() => {}); await Promise.resolve(); expect(f.sent).toEqual([]); f.session.dispose();
  });
  it('serves real data for legacy requestData and never forwards arbitrary commands', async () => {
    const f = fixture(); f.session.receive({ command: 'executeCommand', args: ['workbench.action.closeAllEditors'] }); f.send('unknown'); expect(f.provider.getCompleteDataset).not.toHaveBeenCalled();
    f.session.receive({ command: 'requestData' }); await vi.waitFor(() => expect(f.sent).toEqual([{ command: 'circlePackingData', data }])); f.session.dispose();
  });
  it('acknowledges an export cancellation and does not duplicate an active export', async () => {
    const f = fixture(), pending = deferred<boolean>(); f.host.saveJson = vi.fn(() => pending.promise);
    f.send('exportToJson', 7); await vi.waitFor(() => expect(f.host.saveJson).toHaveBeenCalledOnce()); f.send('exportToJson', 8); expect(f.provider.exportToJson).toHaveBeenCalledOnce();
    pending.resolve(false); await vi.waitFor(() => expect(f.sent).toEqual([{ command: 'circlePackingExported', saved: false, requestId: 7 }])); f.session.dispose();
  });
  it('refuses to prompt for an export whose data read finished after closing', async () => {
    const f = fixture(), pending = deferred<string>(); f.provider.exportToJson.mockReturnValueOnce(pending.promise);
    f.send('exportToJson'); f.session.dispose(); pending.resolve('{}'); await pending.promise; await Promise.resolve(); expect(f.host.saveJson).not.toHaveBeenCalled(); expect(f.sent).toEqual([]);
  });
});
