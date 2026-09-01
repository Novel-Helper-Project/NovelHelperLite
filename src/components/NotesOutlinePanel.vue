<template>
  <div class="notes-panel">
    <div class="mode-switch" role="tablist" aria-label="便签与大纲视图">
      <button
        v-for="item in modes"
        :key="item.key"
        class="mode-btn"
        :class="{ active: mode === item.key }"
        type="button"
        role="tab"
        :aria-selected="mode === item.key"
        @click="mode = item.key"
      >
        {{ item.label }}
      </button>
    </div>

    <div class="notes-toolbar">
      <span class="path-label">{{ currentPath }}</span>
      <button v-if="mode !== 'tracked'" class="icon-btn" type="button" title="新建 Markdown" @click="createFile">
        <span class="material-icons">note_add</span>
      </button>
      <button v-if="mode !== 'tracked'" class="icon-btn" type="button" title="新建文件夹" @click="createFolder">
        <span class="material-icons">create_new_folder</span>
      </button>
      <button class="icon-btn" type="button" title="刷新" @click="refresh">
        <span class="material-icons">refresh</span>
      </button>
    </div>

    <div v-if="!root" class="empty-state">请先打开工作区</div>
    <div v-else-if="loading" class="empty-state">正在读取...</div>
    <div v-else-if="errorMessage" class="error-state">{{ errorMessage }}</div>
    <div v-else-if="!flatNodes.length" class="empty-state">暂无内容</div>
    <div v-else class="notes-tree" role="tree">
      <button
        v-for="node in flatNodes"
        :key="node.id"
        class="tree-row"
        :class="{ selected: selectedId === node.id }"
        :style="{ paddingLeft: `${10 + node.depth * 16}px` }"
        type="button"
        role="treeitem"
        @click="handleNode(node)"
      >
        <span class="material-icons row-icon">{{ nodeIcon(node) }}</span>
        <span class="row-label">{{ node.label }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useQuasar } from 'quasar';
import Fs from 'src/services/filesystem';
import {
  CODE_NOTES_PATHS,
  createNotesFile,
  createNotesFolder,
  ensureTrackedOutline,
  loadNotesOutlineTree,
  type NotesOutlineMode,
  type NotesOutlineNode,
} from 'src/services/notesOutlineCompatibility';
import { useWorkspaceStore } from 'src/stores/workspace';

type FlatNode = NotesOutlineNode & { depth: number };

const modes: Array<{ key: NotesOutlineMode; label: string }> = [
  { key: 'tracked', label: '跟随大纲' },
  { key: 'free', label: '自由大纲' },
  { key: 'notes', label: '便签' },
];

const workspace = useWorkspaceStore();
const $q = useQuasar();
const mode = ref<NotesOutlineMode>('tracked');
const nodes = ref<NotesOutlineNode[]>([]);
const expanded = ref(new Set<string>());
const selectedId = ref('');
const loading = ref(false);
const errorMessage = ref('');
const root = computed(() => workspace.state.rootEntry);
const currentPath = computed(() => CODE_NOTES_PATHS[mode.value]);

const flatNodes = computed(() => {
  const output: FlatNode[] = [];
  const visit = (items: NotesOutlineNode[], depth: number) => {
    for (const item of items) {
      output.push({ ...item, depth });
      if (item.kind === 'directory' && expanded.value.has(item.id) && item.children?.length) {
        visit(item.children, depth + 1);
      }
    }
  };
  visit(nodes.value, 0);
  return output;
});

function nodeIcon(node: FlatNode): string {
  if (node.kind === 'directory') return expanded.value.has(node.id) ? 'folder_open' : 'folder';
  return mode.value === 'tracked' ? 'menu_book' : 'description';
}

async function refresh() {
  if (!root.value) {
    nodes.value = [];
    return;
  }
  loading.value = true;
  errorMessage.value = '';
  try {
    nodes.value = await loadNotesOutlineTree(root.value, mode.value);
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : String(error);
  } finally {
    loading.value = false;
  }
}

function selectedDirectory(): string | undefined {
  const node = flatNodes.value.find((item) => item.id === selectedId.value);
  if (!node) return undefined;
  if (node.kind === 'directory') return node.relativePath;
  const parts = node.relativePath.split('/');
  parts.pop();
  return parts.join('/');
}

async function openEntry(entry: NotesOutlineNode['entry'], relativePath: string, content?: string) {
  const initial = content ?? (await Fs.readText(entry));
  workspace.upsertAndFocus({
    path: entry.path || relativePath,
    name: entry.name,
    content: initial,
    savedContent: initial,
    fsEntry: entry,
    mime: 'text/markdown',
    onSave: async (nextContent: string) => {
      const parts = relativePath.split('/');
      const name = parts.pop();
      if (!root.value || !name) throw new Error('工作区已关闭');
      const parentPath = parts.join('/');
      const parent = await resolveDirectory(parentPath);
      const nextEntry = await Fs.writeText(parent, name, nextContent);
      const active = workspace.state.openFiles.find((file) => file.path === (entry.path || relativePath));
      if (active) active.fsEntry = nextEntry;
    },
  });
}

async function resolveDirectory(relativePath: string) {
  if (!root.value) throw new Error('请先打开工作区');
  let current = root.value;
  for (const part of relativePath.split('/').filter(Boolean)) {
    const child = (await Fs.list(current)).find((entry) => entry.name === part);
    if (!child || child.kind !== 'directory') throw new Error(`目录不存在：${relativePath}`);
    current = child;
  }
  return current;
}

async function handleNode(node: FlatNode) {
  selectedId.value = node.id;
  if (node.kind === 'directory') {
    const next = new Set(expanded.value);
    if (next.has(node.id)) next.delete(node.id);
    else next.add(node.id);
    expanded.value = next;
    if (mode.value === 'tracked' && root.value) {
      try {
        const outline = await ensureTrackedOutline(root.value, node.relativePath, true);
        await openEntry(outline.entry, outline.relativePath, outline.content);
      } catch (error) {
        $q.notify({ type: 'negative', message: error instanceof Error ? error.message : String(error) });
      }
    }
    return;
  }
  try {
    if (mode.value === 'tracked') {
      if (!root.value) return;
      const outline = await ensureTrackedOutline(root.value, node.relativePath, false);
      await openEntry(outline.entry, outline.relativePath, outline.content);
    } else {
      await openEntry(node.entry, node.relativePath);
    }
  } catch (error) {
    $q.notify({ type: 'negative', message: error instanceof Error ? error.message : String(error) });
  }
}

function requestName(title: string, prompt: string): Promise<string | null> {
  return new Promise((resolve) => {
    $q.dialog({ title, prompt: { model: '', type: 'text', label: prompt }, cancel: true })
      .onOk((value: string) => resolve(value))
      .onCancel(() => resolve(null));
  });
}

async function createFile() {
  if (!root.value || mode.value === 'tracked') return;
  const name = await requestName('新建 Markdown', '文件名');
  if (!name) return;
  try {
    const entry = await createNotesFile(root.value, mode.value, name, selectedDirectory());
    const relativePath = `${selectedDirectory() || CODE_NOTES_PATHS[mode.value]}/${entry.name}`;
    await refresh();
    await openEntry(entry, relativePath);
  } catch (error) {
    $q.notify({ type: 'negative', message: error instanceof Error ? error.message : String(error) });
  }
}

async function createFolder() {
  if (!root.value || mode.value === 'tracked') return;
  const name = await requestName('新建文件夹', '文件夹名称');
  if (!name) return;
  try {
    await createNotesFolder(root.value, mode.value, name, selectedDirectory());
    await refresh();
  } catch (error) {
    $q.notify({ type: 'negative', message: error instanceof Error ? error.message : String(error) });
  }
}

watch([root, mode], () => void refresh(), { immediate: true });
</script>

<style scoped>
.notes-panel { display: flex; min-height: 100%; flex-direction: column; color: var(--vscode-foreground); }
.mode-switch { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-bottom: 1px solid var(--vscode-border); }
.mode-btn { min-width: 0; padding: 9px 4px; overflow: hidden; border: 0; background: transparent; color: var(--vscode-descriptionForeground); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.mode-btn.active { box-shadow: inset 0 -2px var(--vscode-focusBorder); color: var(--vscode-foreground); }
.notes-toolbar { display: flex; min-height: 36px; align-items: center; gap: 2px; padding: 4px 6px 4px 10px; border-bottom: 1px solid var(--vscode-border); }
.path-label { min-width: 0; flex: 1; overflow: hidden; color: var(--vscode-descriptionForeground); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.icon-btn { display: grid; width: 28px; height: 28px; flex: 0 0 28px; place-items: center; border: 0; background: transparent; color: inherit; }
.icon-btn:hover, .tree-row:hover { background: var(--vscode-list-hoverBackground); }
.icon-btn .material-icons { font-size: 17px; }
.notes-tree { padding: 4px 0; }
.tree-row { display: flex; width: 100%; min-height: 28px; align-items: center; gap: 5px; padding-top: 3px; padding-right: 8px; padding-bottom: 3px; border: 0; background: transparent; color: inherit; text-align: left; }
.tree-row.selected { background: var(--vscode-list-activeSelectionBackground); color: var(--vscode-list-activeSelectionForeground); }
.row-icon { flex: 0 0 18px; font-size: 17px; }
.row-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.empty-state, .error-state { padding: 18px 12px; color: var(--vscode-descriptionForeground); font-size: 12px; }
.error-state { color: var(--vscode-errorForeground); white-space: pre-wrap; }
</style>
