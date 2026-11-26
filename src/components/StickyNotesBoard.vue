<template>
  <section class="notes-board" aria-label="便签看板">
    <header class="board-heading">
      <div>
        <h1>便签</h1>
      </div>
      <q-btn color="primary" icon="add" label="随手记" :disable="!root" @click="capture" />
    </header>
    <div class="board-tools">
      <q-input
        v-model="query"
        outlined
        dense
        clearable
        label="搜索标题、正文、文件夹"
        class="note-search"
      />
      <q-select
        v-model="sort"
        outlined
        dense
        emit-value
        map-options
        :options="sortOptions"
        label="排序"
      />
      <q-btn flat round icon="refresh" aria-label="刷新便签" :loading="loading" @click="refresh" />
    </div>
    <p class="board-hint">
      共 {{ shown.length }} 张便签
    </p>
    <p v-if="!root">请先打开工作区。</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" role="status">正在读取便签…</p>
    <div v-else-if="!shown.length" class="board-empty">
      <span class="material-icons">sticky_note_2</span>
      <p>
        {{ query ? '未找到匹配的便签' : '暂无便签' }}
      </p>
    </div>
    <div v-else class="note-grid">
      <article
        v-for="note in shown"
        :key="note.relativePath"
        class="note-card"
        :class="{ pinned: pins.includes(note.relativePath) }"
      >
        <div class="note-card-top">
          <span>{{ note.modified ? new Date(note.modified).toLocaleString() : '便签' }}</span>
          <q-btn
            flat
            round
            dense
            icon="push_pin"
            :aria-label="
              pins.includes(note.relativePath) ? '取消置顶 ' + note.title : '置顶 ' + note.title
            "
            :aria-pressed="pins.includes(note.relativePath)"
            :disable="!pinKey"
            @click="togglePin(note.relativePath)"
          />
        </div>
        <button class="note-open" :disabled="!!note.error" @click="openNote(note)">
          <h2>{{ note.title }}</h2>
          <p>{{ note.error || note.preview || '空白便签，点击开始写作' }}</p>
        </button>
        <div class="note-path" :title="note.relativePath">
          {{ note.relativePath.replace('novel-helper/notes/', '') }}
        </div>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useQuasar } from 'quasar';
import { useWorkspaceStore } from 'src/stores/workspace';
import { filterNoteCards, loadNoteCards, type NoteCard } from 'src/services/quickNotes';
import { readProjectText, writeProjectText } from 'src/services/projectCompatibility';
import { useNoteWorkspaceKey } from 'src/composables/useNoteWorkspaceKey';

const $q = useQuasar();
const workspace = useWorkspaceStore();
const root = computed(() => workspace.state.rootEntry);
const cards = ref<NoteCard[]>([]);
const pins = ref<string[]>([]);
const query = ref<string | null>('');
const sort = ref<'recent' | 'title'>('recent');
const sortOptions = [
  { label: '最近修改', value: 'recent' },
  { label: '标题', value: 'title' },
];
const loading = ref(false);
const error = ref('');
const shown = computed(() =>
  filterNoteCards(cards.value, query.value || '', pins.value, sort.value),
);
const { key: workspaceKey } = useNoteWorkspaceKey(root);
const pinKey = computed(() => (workspaceKey.value ? `note-pins:${workspaceKey.value}` : ''));
let generation = 0;

function capture() {
  window.dispatchEvent(new CustomEvent('quick-note'));
}
function togglePin(path: string) {
  pins.value = pins.value.includes(path)
    ? pins.value.filter((value) => value !== path)
    : [...pins.value, path];
  try {
    localStorage.setItem(pinKey.value, JSON.stringify(pins.value));
  } catch {
    $q.notify({ type: 'warning', message: '本设备无法保存置顶状态' });
  }
}
async function refresh() {
  const request = ++generation;
  const current = root.value;
  if (!current) {
    cards.value = [];
    loading.value = false;
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const result = await loadNoteCards(current);
    if (request === generation) cards.value = result;
  } catch (cause) {
    if (request === generation)
      error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    if (request === generation) loading.value = false;
  }
}
async function openNote(note: NoteCard) {
  const openedRoot = root.value;
  if (!openedRoot) return;
  try {
    const path = note.entry.path || note.relativePath;
    const existing = workspace.state.openFiles.find((file) => file.path === path);
    if (existing && !existing.isUnloaded) {
      workspace.setActiveFile(path);
    } else {
      const content = await readProjectText(openedRoot, note.relativePath);
      if (content === null) throw new Error('便签已被移动或删除，请刷新列表');
      if (root.value !== openedRoot) return;
      let savedVersion = content;
      workspace.upsertAndFocus({
        path,
        name: note.entry.name,
        content,
        savedContent: content,
        fsEntry: note.entry,
        mime: 'text/markdown',
        onSave: async (next) => {
          if (root.value !== openedRoot) throw new Error('工作区已切换，请返回原工作区保存');
          const disk = await readProjectText(openedRoot, note.relativePath);
          if (disk !== savedVersion)
            throw new Error('便签已在其他位置修改。请保留当前文字，重新打开磁盘版本进行比较');
          await writeProjectText(openedRoot, note.relativePath, next);
          savedVersion = next;
        },
      });
    }
    window.dispatchEvent(new CustomEvent('open-editor'));
  } catch (cause) {
    $q.notify({ type: 'negative', message: String(cause) });
  }
}
watch(
  [root, pinKey],
  () => {
    pins.value = [];
    query.value = '';
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(pinKey.value) || '[]');
      if (Array.isArray(stored))
        pins.value = stored.filter((value): value is string => typeof value === 'string');
    } catch {
      /* An invalid UI preference must not block access to notes. */
    }
    void refresh();
  },
  { immediate: true },
);
function changed() {
  void refresh();
}
onMounted(() => {
  window.addEventListener('workspace-files-changed', changed);
  window.addEventListener('git-sync-completed', changed);
  window.addEventListener('focus', changed);
});
onBeforeUnmount(() => {
  generation++;
  window.removeEventListener('workspace-files-changed', changed);
  window.removeEventListener('git-sync-completed', changed);
  window.removeEventListener('focus', changed);
});
</script>

<style scoped>
.notes-board {
  height: 100%;
  overflow-y: auto;
  padding: clamp(16px, 3vw, 36px);
  color: var(--vscode-foreground);
}
.board-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 16px;
}
h1 {
  margin: 0;
  font-size: 24px;
  font-weight: 600;
  line-height: 1.4;
}
.board-heading p,
.board-hint {
  color: var(--vscode-descriptionForeground);
  font-size: 13px;
}
.board-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 20px;
}
.note-search {
  flex: 1 1 220px;
}
.note-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
  gap: 16px;
  padding-bottom: 24px;
}
.note-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--vscode-border);
  border-top: 3px solid #d9b45b;
  border-radius: 10px;
  background: var(--vscode-sideBar-background);
}
.note-card.pinned {
  border-top-color: #85bb8f;
}
.note-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px 0;
  font-size: 11px;
  color: var(--vscode-descriptionForeground);
}
.note-open {
  flex: 1;
  padding: 12px 16px;
  background: none;
  border: 0;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.note-open:focus-visible {
  outline: 2px solid var(--vscode-focusBorder);
}
.note-open h2 {
  font-size: 17px;
  line-height: 1.5;
  margin: 0 0 12px;
  overflow-wrap: anywhere;
}
.note-open p {
  font-size: 13px;
  line-height: 1.75;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 7;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.note-path {
  font-size: 11px;
  padding: 10px 16px;
  border-top: 1px solid var(--vscode-border);
  color: var(--vscode-descriptionForeground);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.board-empty {
  padding: 60px 10px;
  text-align: center;
  color: var(--vscode-descriptionForeground);
}
.board-empty .material-icons {
  font-size: 48px;
}
</style>
