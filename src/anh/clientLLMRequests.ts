/** ANH-wide request cancellation; each feature retains ownership of its client lifetime. */
const cancellers = new Set<() => void>();
export function registerAnhRequestCanceller(cancel: () => void) {
  cancellers.add(cancel);
  return { dispose: () => { cancellers.delete(cancel); } };
}
export function abortAllAnhRequests() {
  for (const cancel of [...cancellers]) cancel();
}
