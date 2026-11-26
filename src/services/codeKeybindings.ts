import { shallowRef } from 'vue';
import { Disposable, type ContributedKeybinding, type ContributedCommand } from '@anh/compat-core';

type Source = { id: string; bindings: readonly ContributedKeybinding[]; commands: readonly ContributedCommand[] };
const sources = new Map<string, Source>();
const contexts = new Map<number, (command: string) => boolean>();
export const codeKeybindingRevision = shallowRef(0);
/** Declarative bindings survive deactivation; unavailable commands never consume a key. */
export function registerCodeKeybindings(id: string, manifest: Record<string, unknown>) {
  const contributes = manifest.contributes as { keybindings?: unknown; commands?: unknown } | undefined;
  if (!Array.isArray(contributes?.keybindings) || !contributes.keybindings.length) return new Disposable(() => {});
  if (sources.has(id)) throw new Error(`Keybinding source already registered: ${id}`);
  const bindings = (contributes.keybindings as unknown[]).filter((value): value is ContributedKeybinding => !!value && typeof value === 'object'
    && 'key' in value && typeof value.key === 'string' && 'command' in value && typeof value.command === 'string'
    && ['when', 'mac', 'win', 'linux'].every(key => !(key in value) || typeof (value as Record<string, unknown>)[key] === 'string'));
  const commands = (Array.isArray(contributes.commands) ? contributes.commands : []).filter((value): value is ContributedCommand => !!value && typeof value === 'object'
    && 'command' in value && typeof value.command === 'string' && (!('enablement' in value) || typeof value.enablement === 'string'));
  const source: Source = { id, bindings, commands };
  sources.set(id, source); codeKeybindingRevision.value++;
  return new Disposable(() => { if (sources.get(id) === source) { sources.delete(id); codeKeybindingRevision.value++; } });
}
export function codeKeybindingSources(): readonly Source[] { return [...sources.values()]; }
/** Mobile paragraph input can consult the same native when/enablement conditions. */
export function registerCodeKeybindingContext(uid: number, accepts: (command: string) => boolean) {
  contexts.set(uid, accepts);
  return new Disposable(() => { if (contexts.get(uid) === accepts) contexts.delete(uid); });
}
export function isCodeKeybindingEnabled(uid: number, command: string): boolean { return contexts.get(uid)?.(command) ?? false; }
