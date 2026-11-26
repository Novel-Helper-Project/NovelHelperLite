import { Range } from 'monaco-editor';
import { RoleCardDocument } from '@anh/compat-core/role-card-document';
import { cloneRoleValue, type RoleCardModelWithId } from '@anh/compat-core/role-card-model';
import type { LookupKeyGenerationKind } from '@anh/compat-core/role-lookup-generation';
import { getMonacoDocument } from 'src/services/monacoDocuments';
import { getCodeTextDocument } from 'src/services/codeTextDocuments';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import { EventEmitter } from '@anh/compat-core';
import { editorInstanceId } from 'src/services/editorTabIdentity';
import type { createAnhLookupKeyGeneration } from './lookupKeys';

const reveals = new EventEmitter<number>();
const pending = new Map<
  number,
  { workspaceId: string; root: OpenFile['workspaceRoot'] | null; name: string }
>();
export const onAnhRoleCardReveal = reveals.event;
export function revealAnhRoleCard(file: OpenFile, name: string) {
  const store = useWorkspaceStore(),
    instance = editorInstanceId(file);
  pending.clear();
  pending.set(instance, {
    workspaceId: store.state.workspaceId,
    root: store.state.rootEntry,
    name,
  });
  reveals.fire(instance);
}
export function takeAnhRoleCardReveal(file: OpenFile) {
  const instance = editorInstanceId(file),
    value = pending.get(instance),
    store = useWorkspaceStore();
  pending.delete(instance);
  return value?.workspaceId === store.state.workspaceId && value.root === store.state.rootEntry
    ? value.name
    : undefined;
}

/** ANH adapter: source and card views use one text model and one undo history. */
export function createAnhRoleCardEditor(file: OpenFile) {
  const store = useWorkspaceStore(),
    root = store.state.rootEntry,
    id = store.state.workspaceId;
  const canonical = () => store.state.openFiles.find((item) => item.uid === file.uid);
  const current = () =>
    store.state.rootEntry === root &&
    store.state.workspaceId === id &&
    canonical()?.path === file.path;
  const model = getMonacoDocument(file, 'plaintext');
  const document = getCodeTextDocument(() => canonical() ?? file, model);
  let session = new RoleCardDocument(document.getText()),
    disposed = false,
    generation = 0;
  let lookup: ReturnType<typeof createAnhLookupKeyGeneration> | undefined;
  const lookupRequests = new Set<AbortController>();
  const assert = () => {
    if (disposed || !current() || model.isDisposed())
      throw new Error('角色编辑器已关闭或工作区已切换');
  };
  const editor = {
    document,
    get session() {
      return session;
    },
    reload() {
      assert();
      session = new RoleCardDocument(document.getText());
      return session;
    },
    update(cards: readonly RoleCardModelWithId[]) {
      assert();
      const next = session.update(cards, document.getText());
      if (next.text !== session.text) {
        // Synchronous model edit prevents a workspace/version change between validation
        // and mutation. Code's document adapter publishes dirty state and content events.
        model.pushStackElement();
        model.pushEditOperations(
          null,
          [
            {
              range: new Range(
                1,
                1,
                model.getLineCount(),
                model.getLineContent(model.getLineCount()).length + 1,
              ),
              text: next.text,
            },
          ],
          () => null,
        );
        model.pushStackElement();
        if (!current() || document.getText() !== next.text)
          throw new Error('角色文档已变化，请刷新后重试');
      }
      session = next;
      return session;
    },
    async generateLookupKeys(cardId: string, kind: LookupKeyGenerationKind) {
      assert();
      const baseline = session,
        version = document.version;
      const card = baseline.cards.find((card) => card.id === cardId);
      if (!card) throw new Error('角色已不存在，请刷新后重试');
      // Dictionaries load only when requested; Lite Editor stays independent of ANH rules.
      const { pickRoleLookupKeys } =
        await import('../../../andrea-novel-helper/src/commands/portableRoleLookupCandidates');
      assert();
      if (baseline !== session || document.version !== version)
        throw new Error('角色文档已变化，请重新生成查询键');
      const { createAnhLookupKeyGeneration } = await import('./lookupKeys');
      assert();
      lookup ??= createAnhLookupKeyGeneration();
      const request = new AbortController(); lookupRequests.add(request);
      const isCurrent = () => !disposed && current() && !model.isDisposed() && baseline === session && document.version === version;
      const changed = model.onDidChangeContent(() => request.abort());
      let values: string[] | undefined;
      try {
        values = await pickRoleLookupKeys(card.base, kind, { isCurrent, candidates: () => lookup!.getRequestedLookupKeyCandidates(card.base, kind, document.uri.fsPath, { signal: request.signal }) });
      } finally { changed.dispose(); lookupRequests.delete(request); }
      assert();
      if (baseline !== session || document.version !== version)
        throw new Error('角色文档已变化，请重新生成查询键');
      if (values === undefined) return session;
      const cards = baseline.cards,
        target = cards.find((card) => card.id === cardId)!;
      target.base[kind === 'pinyin' ? 'lookupKeys_pinyin' : 'lookupKeys_romanized'] = values;
      return editor.update(cards);
    },
    async generateRoles(options: unknown) {
      assert();
      const request = ++generation;
      let baseline = session,
        version = document.version;
      const check = () => {
        assert();
        if (request !== generation || baseline !== session || document.version !== version)
          throw new Error('角色文档或生成请求已变化，请重新生成');
      };
      const { generateRoleCandidates } = await import('./nameGenerator');
      check();
      const candidates = await generateRoleCandidates(options);
      check();
      const used = new Set<string>();
      return {
        candidates: cloneRoleValue(candidates),
        add(candidateId: string) {
          check();
          const candidate = candidates.find((candidate) => candidate.id === candidateId);
          if (!candidate || used.has(candidateId)) throw new Error('此候选已添加或已失效');
          if (
            baseline.cards.some(
              (card) =>
                card.base.name === candidate.base.name ||
                (candidate.base.uuid && card.base.uuid === candidate.base.uuid),
            )
          )
            throw new Error('角色库已包含同名角色或 UUID');
          const next = editor.update([...baseline.cards, cloneRoleValue(candidate)]);
          baseline = next;
          version = document.version;
          used.add(candidateId);
          return next;
        },
      };
    },
    async save() {
      assert();
      return document.save();
    },
    dispose() {
      disposed = true;
      for (const request of lookupRequests) request.abort();
      lookup?.dispose();
    },
  };
  return editor;
}
