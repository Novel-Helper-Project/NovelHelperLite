<template>
  <q-card class="comments-panel" @focusin="activateSource" @pointerdown.capture="activateSource">
    <q-card-section class="row items-center q-pb-sm">
      <div class="text-h6">文档批注</div>
      <q-space /><q-btn flat round icon="close" @click="$emit('close')" />
    </q-card-section>
    <q-card-section class="q-pt-none">
      <div class="text-caption q-mb-sm">{{ file.name }}</div>
      <q-banner v-if="error" class="bg-red-1 text-negative q-mb-sm">{{ error }}</q-banner>
      <div class="row q-gutter-sm q-mb-md">
        <q-btn
          color="primary"
          icon="add_comment"
          label="批注当前选区"
          :loading="busy"
          @click="create"
        />
        <q-btn flat icon="refresh" label="刷新" :disable="busy" @click="refresh" />
      </div>
      <q-toggle v-model="showResolved" label="显示已解决" :disable="showDeleted" />
      <q-toggle v-model="showDeleted" label="显示已删除" />
      <div v-if="!visibleThreads.length" class="text-grey q-py-lg">
        {{ showDeleted ? '没有已删除的批注。' : '暂无批注。选中文字后即可添加。' }}
      </div>
      <q-card v-for="thread in visibleThreads" :key="thread.id" flat bordered class="q-mb-md">
        <q-card-section>
          <q-chip v-if="thread.deleted" size="sm">已删除</q-chip>
          <q-chip v-if="thread.status === 'resolved'" size="sm">已解决</q-chip>
          <q-btn flat dense icon="my_location" label="定位原文" @click="locate(thread)" />
          <div v-if="thread.anchor.selTexts.length" class="anchor-text">
            {{ thread.anchor.selTexts.join(' … ') }}
          </div>
          <div v-for="message in thread.messages" :key="message.id" class="q-my-md">
            <div class="text-caption text-grey">
              {{ message.author }} · {{ new Date(message.createdAt).toLocaleString() }}
            </div>
            <div class="comment-body">{{ message.body }}</div>
          </div>
          <q-btn
            v-if="thread.deleted"
            flat
            dense
            icon="restore"
            label="恢复"
            :disable="busy"
            @click="restore(thread.id)"
          />
          <div v-else class="row q-gutter-sm">
            <q-btn flat dense label="回复" :disable="busy" @click="reply(thread.id)" />
            <q-btn
              flat
              dense
              :label="thread.status === 'open' ? '解决' : '重新打开'"
              :disable="busy"
              @click="change(thread.id, { status: thread.status === 'open' ? 'resolved' : 'open' })"
            />
            <q-btn
              flat
              dense
              color="negative"
              label="删除"
              :disable="busy"
              @click="remove(thread.id)"
            />
          </div>
        </q-card-section>
      </q-card>
    </q-card-section>
  </q-card>
</template>

<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { Dialog } from 'quasar';
import { useWorkspaceStore, type OpenFile } from 'src/stores/workspace';
import { getCodeEditor } from 'src/services/codeApi';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { editorInstanceId } from 'src/services/editorTabIdentity';
import type { CommentMetadata } from '@anh/compat-core';
import {
  addDocumentComment,
  changeDocumentComment,
  loadDocumentComments,
  loadDeletedDocumentComments,
  restoreDocumentComment,
  onDidChangeDocumentComments,
  type DocumentComments,
} from 'src/services/commentsCompatibility';
import { currentCommentAnchor, revealComment } from 'src/anh/comments';
import { workspaceRelativePath } from 'src/services/fileTracking';
import { commentDocumentRedirect } from '../../../andrea-novel-helper/src/context/commentRedirect';
const props = defineProps<{ file: OpenFile }>();
defineEmits<{ close: [] }>();
const data = ref<DocumentComments>({ docUuid: null, threads: [] });
const error = ref('');
const busy = ref(false);
const showResolved = ref(false);
const showDeleted = ref(false);
const visibleThreads = computed(() =>
  data.value.threads.filter(
    (thread) => showDeleted.value || showResolved.value || thread.status === 'open',
  ),
);
let sequence = 0,
  disposed = false;
let sourceBinding: { dispose(): void } | undefined;
function activateSource() {
  const document = getCodeEditor(editorInstanceId(props.file))?.document;
  if (!document || document.isClosed) return;
  if (sourceBinding && commentDocumentRedirect.getSourceDocumentSync() === document) return;
  const previous = sourceBinding;
  sourceBinding = commentDocumentRedirect.bind(document.uri.toString());
  previous?.dispose();
}
function capture() {
  const store = useWorkspaceStore(),
    file = props.file,
    root = file.workspaceRoot;
  const workspaceId = store.state.workspaceId,
    document = getCodeEditor(editorInstanceId(file))?.document;
  const version = document?.version,
    path = file.path,
    instance = editorInstanceId(file);
  const assert = () => {
    if (
      disposed ||
      !root ||
      store.state.rootEntry !== root ||
      store.state.workspaceId !== workspaceId ||
      props.file.path !== path ||
      editorInstanceId(props.file) !== instance ||
      document?.isClosed ||
      (document && document.version !== version)
    )
      throw new Error('批注文档已变化或工作区已切换，请重试');
  };
  assert();
  return { assert, root: root!, file, document };
}
const commentsListener = onDidChangeDocumentComments(() => {
  void refresh();
});
onBeforeUnmount(() => {
  sourceBinding?.dispose();
  commentsListener.dispose();
  disposed = true;
  sequence++;
});
async function refresh() {
  const current = ++sequence;
  const file = props.file;
  const root = file.workspaceRoot,
    workspaceId = useWorkspaceStore().state.workspaceId;
  const currentRequest = () =>
    !disposed &&
    current === sequence &&
    useWorkspaceStore().state.rootEntry === root &&
    useWorkspaceStore().state.workspaceId === workspaceId;
  if (!file.workspaceRoot) {
    error.value = '此文档尚未关联工作区，请从文件树重新打开';
    return;
  }
  busy.value = true;
  error.value = '';
  try {
    const result = await (showDeleted.value ? loadDeletedDocumentComments : loadDocumentComments)(
      file.workspaceRoot,
      workspaceRelativePath(file.workspaceRoot, file.path),
    );
    if (currentRequest()) data.value = result;
  } catch (e) {
    if (currentRequest()) error.value = e instanceof Error ? e.message : String(e);
  } finally {
    if (currentRequest()) busy.value = false;
  }
}
async function run(task: () => Promise<unknown>, assert: () => void) {
  busy.value = true;
  error.value = '';
  try {
    assert();
    await task();
    assert();
    await refresh();
  } catch (e) {
    if (!disposed) error.value = e instanceof Error ? e.message : String(e);
  } finally {
    if (!disposed) busy.value = false;
  }
}
function create() {
  const file = props.file;
  try {
    const anchor = currentCommentAnchor(editorInstanceId(file));
    const { root, document, assert } = capture();
    if (!document) throw new Error('请先切换到文本编辑器');
    const path = workspaceRelativePath(root, file.path);
    Dialog.create({
      title: '添加批注',
      message: '保存正文后创建批注',
      prompt: { model: '', type: 'textarea' },
      cancel: true,
    }).onOk((body: string) => {
      void run(async () => {
        if (!(await document.save())) throw new Error('保存正文未完成，未创建批注');
        assert();
        const author =
          codeConfiguration
            .getConfiguration('AndreaNovelHelper.comments', { root })
            .get<string>('authorName', '')
            .trim() || '作者';
        await addDocumentComment(root, path, anchor, body, author, assert);
      }, assert);
    });
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e);
  }
}
function change(id: string, update: Parameters<typeof changeDocumentComment>[3]) {
  try {
    const { root, assert } = capture(),
      uuid = data.value.docUuid;
    if (uuid) void run(() => changeDocumentComment(root, uuid, id, update, assert), assert);
  } catch (reason) {
    error.value = String(reason);
  }
}
function reply(id: string) {
  try {
    const { root, assert } = capture(),
      uuid = data.value.docUuid;
    Dialog.create({
      title: '回复批注',
      prompt: { model: '', type: 'textarea' },
      cancel: true,
    }).onOk((body: string) => {
      if (uuid)
        void run(
          () =>
            changeDocumentComment(
              root,
              uuid,
              id,
              {
                reply: body,
                author:
                  codeConfiguration
                    .getConfiguration('AndreaNovelHelper.comments', { root })
                    .get<string>('authorName', '')
                    .trim() || '作者',
              },
              assert,
            ),
          assert,
        );
    });
  } catch (reason) {
    error.value = String(reason);
  }
}
function remove(id: string) {
  try {
    const { root, assert } = capture(),
      uuid = data.value.docUuid;
    Dialog.create({
      title: '删除批注',
      message: '批注会移入已删除列表，可随时恢复。',
      cancel: true,
    }).onOk(() => {
      if (uuid)
        void run(() => changeDocumentComment(root, uuid, id, { deleted: true }, assert), assert);
    });
  } catch (reason) {
    error.value = String(reason);
  }
}
function restore(id: string) {
  try {
    const { root, file, assert } = capture();
    const path = workspaceRelativePath(root, file.path);
    void run(() => restoreDocumentComment(root, path, id, assert), assert);
  } catch (reason) {
    error.value = String(reason);
  }
}
function locate(thread: CommentMetadata) {
  if (!revealComment(editorInstanceId(props.file), thread.anchor))
    error.value = '无法唯一定位原文，文字可能已修改；请根据引用内容查找';
}
watch(showDeleted, () => {
  data.value = { docUuid: null, threads: [] };
  void refresh();
});
watch(
  () => props.file.uid,
  () => {
    sourceBinding?.dispose();
    data.value = { docUuid: null, threads: [] };
    void refresh();
  },
  { immediate: true },
);
</script>

<style scoped>
.comments-panel {
  width: min(460px, 100vw);
  max-height: 90vh;
  overflow-y: auto;
}
.comment-body,
.anchor-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.anchor-text {
  border-left: 3px solid var(--q-primary);
  padding: 8px;
  margin-top: 8px;
  opacity: 0.8;
}
</style>
