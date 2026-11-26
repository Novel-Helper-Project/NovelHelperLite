<template>
  <nav ref="barRef" class="workbench-menubar" :class="{ 'is-compact': compact }" aria-label="主菜单栏">
    <div
      v-for="menu in menus"
      :key="menu.id"
      class="menubar-item"
      :class="{ 'is-open': openMenuId === menu.id }"
    >
      <button
        type="button"
        class="menubar-trigger"
        :aria-expanded="openMenuId === menu.id"
        aria-haspopup="menu"
        @click.stop="toggleMenu(menu.id, $event)"
        @mouseenter="handleHover(menu.id, $event)"
      >
        {{ compact ? menu.shortLabel : menu.label }}
      </button>
    </div>

    <Teleport to="body">
      <div
        v-if="activeMenu"
        ref="dropdownRef"
        class="menubar-dropdown"
        role="menu"
        :style="dropdownStyle"
        @click.stop
      >
        <template
          v-for="(entry, index) in activeMenu.items"
          :key="entry.kind === 'separator' ? `sep-${index}` : entry.id"
        >
          <div v-if="entry.kind === 'separator'" class="menubar-separator" role="separator" />
          <button
            v-else
            type="button"
            class="menubar-action"
            role="menuitem"
            :disabled="entry.disabled"
            @click="runItem(entry)"
          >
            <span class="menubar-action-label">{{ entry.label }}</span>
            <span v-if="entry.shortcut && !compact" class="menubar-action-shortcut">{{ entry.shortcut }}</span>
          </button>
        </template>
      </div>
    </Teleport>
  </nav>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { commands, runActiveMonacoAction, window as codeWindow } from 'src/services/codeApi';
import { useWorkspaceStore } from 'src/stores/workspace';
import { saveFile } from 'src/services/fileSaver';
import { invokeEditorCommand, type EditorCommand } from 'src/services/editorCommands';
import { editorInstanceId } from 'src/services/editorTabIdentity';

type MenuActionItem = {
  kind: 'action';
  id: string;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  run: () => void | Promise<unknown>;
};

type MenuSeparatorItem = {
  kind: 'separator';
};

type MenuEntry = MenuActionItem | MenuSeparatorItem;

interface TopMenu {
  id: string;
  label: string;
  shortLabel: string;
  items: MenuEntry[];
}

withDefaults(defineProps<{ compact?: boolean }>(), { compact: false });
const emit = defineEmits<{ toggleSidebar: [] }>();

const workspaceStore = useWorkspaceStore();
const barRef = ref<HTMLElement | null>(null);
const dropdownRef = ref<HTMLElement | null>(null);
const openMenuId = ref<string | null>(null);
const dropdownPos = ref({ top: 40, left: 8 });

const hasWorkspace = computed(() => !!workspaceStore.state.rootEntry);
const activeFile = computed(() => workspaceStore.state.currentFile);
const hasEditableText = computed(() => !!activeFile.value && !activeFile.value.webviewId && !activeFile.value.isSettings && !activeFile.value.diffData && !activeFile.value.isImage);
const canSplitClose = computed(() => !!activeFile.value);

const exec = (commandId: string, ...args: unknown[]) => () => commands.executeCommand(commandId, ...args);
const clipboardAction = (actionId: EditorCommand) => () => {
  const file = activeFile.value;
  if (!file) return;
  return invokeEditorCommand(file.path, actionId, editorInstanceId(file));
};
const editorAction = (actionId: string) => () => runActiveMonacoAction(actionId);

const menus = computed<TopMenu[]>(() => [
  {
    id: 'file',
    label: '文件(F)',
    shortLabel: '文件',
    items: [
      { kind: 'action', id: 'file.openFolder', label: '打开工作区...', shortcut: 'Ctrl+K Ctrl+O', run: exec('workbench.action.files.openFolder') },
      { kind: 'action', id: 'file.openRecent', label: '打开最近的工作区...', run: exec('workbench.action.openRecent') },
      { kind: 'separator' },
      {
        kind: 'action',
        id: 'file.save',
        label: '保存',
        shortcut: 'Ctrl+S',
        disabled: !hasEditableText.value,
        run: () => (activeFile.value ? saveFile(activeFile.value) : undefined),
      },
      { kind: 'separator' },
      { kind: 'action', id: 'file.initWizard', label: '项目初始化向导', disabled: !hasWorkspace.value, run: exec('AndreaNovelHelper.projectInitWizard.graphical') },
      { kind: 'action', id: 'file.projectSettings', label: '项目设置', disabled: !hasWorkspace.value, run: exec('AndreaNovelHelper.openProjectSettings') },
      { kind: 'action', id: 'file.batchExport', label: '批量导出...', disabled: !hasWorkspace.value, run: exec('andrea.batchExport.open') },
      { kind: 'separator' },
      {
        kind: 'action',
        id: 'file.closeTab',
        label: '关闭编辑器',
        shortcut: 'Ctrl+W',
        disabled: !canSplitClose.value,
        run: () => {
          const file = activeFile.value;
          if (file) workspaceStore.closeFile(file.path);
        },
      },
    ],
  },
  {
    id: 'edit',
    label: '编辑(E)',
    shortLabel: '编辑',
    items: [
      { kind: 'action', id: 'edit.undo', label: '撤销', shortcut: 'Ctrl+Z', disabled: !hasEditableText.value, run: editorAction('undo') },
      { kind: 'action', id: 'edit.redo', label: '恢复', shortcut: 'Ctrl+Y', disabled: !hasEditableText.value, run: editorAction('redo') },
      { kind: 'separator' },
      { kind: 'action', id: 'edit.cut', label: '剪切', shortcut: 'Ctrl+X', disabled: !hasEditableText.value, run: clipboardAction('cut') },
      { kind: 'action', id: 'edit.copy', label: '复制', shortcut: 'Ctrl+C', disabled: !hasEditableText.value, run: clipboardAction('copy') },
      { kind: 'action', id: 'edit.paste', label: '粘贴', shortcut: 'Ctrl+V', disabled: !hasEditableText.value, run: clipboardAction('paste') },
      { kind: 'separator' },
      { kind: 'action', id: 'edit.find', label: '查找', shortcut: 'Ctrl+F', disabled: !hasEditableText.value, run: editorAction('actions.find') },
      { kind: 'action', id: 'edit.replace', label: '替换', shortcut: 'Ctrl+H', disabled: !hasEditableText.value, run: editorAction('editor.action.startFindReplaceAction') },
      {
        kind: 'action',
        id: 'edit.findInFiles',
        label: '在工作区中查找',
        shortcut: 'Ctrl+Shift+F',
        run: () => { window.dispatchEvent(new CustomEvent('open-sidebar-tab', { detail: 'search' })); },
      },
      { kind: 'separator' },
      { kind: 'action', id: 'edit.format', label: '一键自动排版', disabled: !hasEditableText.value, run: exec('andrea.formatDocument') },
    ],
  },
  {
    id: 'selection',
    label: '选择(S)',
    shortLabel: '选择',
    items: [
      { kind: 'action', id: 'sel.all', label: '全选', shortcut: 'Ctrl+A', disabled: !hasEditableText.value, run: editorAction('editor.action.selectAll') },
      { kind: 'action', id: 'sel.expand', label: '扩大选区', shortcut: 'Shift+Alt+Right', disabled: !hasEditableText.value, run: editorAction('editor.action.smartSelect.expand') },
      { kind: 'action', id: 'sel.shrink', label: '缩小选区', shortcut: 'Shift+Alt+Left', disabled: !hasEditableText.value, run: editorAction('editor.action.smartSelect.shrink') },
      { kind: 'separator' },
      { kind: 'action', id: 'sel.copyUp', label: '向上复制行', shortcut: 'Shift+Alt+Up', disabled: !hasEditableText.value, run: editorAction('editor.action.copyLinesUpAction') },
      { kind: 'action', id: 'sel.copyDown', label: '向下复制行', shortcut: 'Shift+Alt+Down', disabled: !hasEditableText.value, run: editorAction('editor.action.copyLinesDownAction') },
      { kind: 'action', id: 'sel.moveUp', label: '向上移动行', shortcut: 'Alt+Up', disabled: !hasEditableText.value, run: editorAction('editor.action.moveLinesUpAction') },
      { kind: 'action', id: 'sel.moveDown', label: '向下移动行', shortcut: 'Alt+Down', disabled: !hasEditableText.value, run: editorAction('editor.action.moveLinesDownAction') },
    ],
  },
  {
    id: 'view',
    label: '查看(V)',
    shortLabel: '查看',
    items: [
      { kind: 'action', id: 'view.commandPalette', label: '命令面板...', shortcut: 'Ctrl+Shift+P', run: exec('workbench.action.showCommands') },
      { kind: 'action', id: 'view.selectTheme', label: '颜色主题...', run: exec('workbench.action.selectTheme') },
      { kind: 'action', id: 'view.importTheme', label: '导入 VS Code 颜色主题 (.json)...', run: exec('workbench.action.importColorTheme') },
      { kind: 'separator' },
      { kind: 'action', id: 'view.toggleSidebar', label: '切换主侧栏', shortcut: 'Ctrl+B', run: () => emit('toggleSidebar') },
      { kind: 'action', id: 'view.output', label: '输出面板', run: exec('workbench.action.output.toggleOutput') },
      { kind: 'separator' },
      { kind: 'action', id: 'view.splitRight', label: '向右拆分编辑器', run: exec('workbench.action.splitEditorRight') },
      { kind: 'action', id: 'view.splitDown', label: '向下拆分编辑器', run: exec('workbench.action.splitEditorDown') },
      { kind: 'action', id: 'view.joinGroups', label: '合并所有编辑器组', run: exec('workbench.action.joinAllGroups') },
      { kind: 'separator' },
      { kind: 'action', id: 'view.explorer', label: '资源管理器', run: () => { window.dispatchEvent(new CustomEvent('open-sidebar-tab', { detail: 'explorer' })); } },
      { kind: 'action', id: 'view.notes', label: '便签与大纲', run: () => { window.dispatchEvent(new CustomEvent('open-sidebar-tab', { detail: 'notes' })); } },
      { kind: 'action', id: 'view.git', label: 'Git 同步', run: () => { window.dispatchEvent(new CustomEvent('open-sidebar-tab', { detail: 'git' })); } },
      { kind: 'separator' },
      { kind: 'action', id: 'view.dashboard', label: '创作工作台', disabled: !hasWorkspace.value, run: exec('andrea.openWritingDashboard') },
      { kind: 'action', id: 'view.globalRoles', label: '全局角色面板', disabled: !hasWorkspace.value, run: exec('andrea.openGlobalRolePanel') },
      { kind: 'action', id: 'view.comments', label: '批注总览', disabled: !hasWorkspace.value, run: exec('andrea.comments.open') },
      { kind: 'action', id: 'view.graph', label: '角色关系图', disabled: !hasWorkspace.value, run: exec('andrea.openRoleRelationshipGraph') },
    ],
  },
  {
    id: 'go',
    label: '转到(G)',
    shortLabel: '转到',
    items: [
      { kind: 'action', id: 'go.line', label: '转到行/列...', shortcut: 'Ctrl+G', disabled: !hasEditableText.value, run: editorAction('editor.action.gotoLine') },
      { kind: 'action', id: 'go.definition', label: '转到定义', shortcut: 'F12', disabled: !hasEditableText.value, run: editorAction('editor.action.revealDefinition') },
      { kind: 'action', id: 'go.references', label: '查找所有引用', shortcut: 'Shift+F12', disabled: !hasEditableText.value, run: editorAction('editor.action.goToReferences') },
      { kind: 'separator' },
      { kind: 'action', id: 'go.nextGroup', label: '聚焦下一编辑器组', run: exec('workbench.action.focusNextGroup') },
      { kind: 'action', id: 'go.prevGroup', label: '聚焦上一编辑器组', run: exec('workbench.action.focusPreviousGroup') },
      { kind: 'separator' },
      { kind: 'action', id: 'go.hello', label: '欢迎页 (Hello)', run: exec('AndreaNovelHelper.openHello') },
    ],
  },
  {
    id: 'run',
    label: '运行(R)',
    shortLabel: '运行',
    items: [
      { kind: 'action', id: 'run.quickNote', label: '随手记', shortcut: 'Ctrl+Shift+J', disabled: !hasWorkspace.value, run: () => { window.dispatchEvent(new CustomEvent('quick-note')); } },
      { kind: 'action', id: 'run.nameGen', label: '角色姓名生成器', disabled: !hasWorkspace.value, run: exec('AndreaNovelHelper.nameGenerator.open') },
      { kind: 'separator' },
      { kind: 'action', id: 'run.refMaintenance', label: '引用与路径维护', disabled: !hasWorkspace.value, run: exec('AndreaNovelHelper.showReferenceMaintenance') },
      { kind: 'action', id: 'run.externalResources', label: '外部资源包管理', disabled: !hasWorkspace.value, run: exec('AndreaNovelHelper.showExternalResourceManage') },
      { kind: 'action', id: 'run.dbManage', label: '写作统计数据库管理', disabled: !hasWorkspace.value, run: exec('andrea.database.manage') },
      { kind: 'separator' },
      { kind: 'action', id: 'run.reloadExt', label: '重新加载 ANH 扩展', run: exec('anhLite.extensions.reload') },
    ],
  },
  {
    id: 'terminal',
    label: '终端(T)',
    shortLabel: '终端',
    items: [
      { kind: 'action', id: 'term.output', label: '切换输出面板', run: exec('workbench.action.output.toggleOutput') },
      {
        kind: 'action',
        id: 'term.notice',
        label: '集成终端说明',
        run: () => codeWindow.showInformationMessage('Web / 移动端浏览器沙箱不支持本地 Shell 终端，可通过输出面板查看扩展与同步日志。'),
      },
    ],
  },
  {
    id: 'help',
    label: '帮助(H)',
    shortLabel: '帮助',
    items: [
      { kind: 'action', id: 'help.hello', label: '欢迎页 (Hello)', run: exec('AndreaNovelHelper.openHello') },
      { kind: 'action', id: 'help.guide', label: '完整功能引导', run: exec('AndreaNovelHelper.showGuide') },
      { kind: 'action', id: 'help.docs', label: '文档中心', run: exec('AndreaNovelHelper.showGuideDoc') },
      { kind: 'separator' },
      { kind: 'action', id: 'help.quickSettings', label: '图形化快速设置', run: exec('andrea.openGraphicalQuickSettings') },
      { kind: 'action', id: 'help.fullSettings', label: '完整扩展设置编辑器', run: exec('andrea.openEditorSettingsEnhanced') },
      { kind: 'action', id: 'help.editorSettings', label: '编辑器设置', shortcut: 'Ctrl+,', run: exec('workbench.action.openSettings') },
      { kind: 'separator' },
      { kind: 'action', id: 'help.about', label: '关于 ANH Lite (Lite Editor)', run: exec('workbench.action.showAboutDialog', 'overview') },
      { kind: 'action', id: 'help.aboutAnh4Lite', label: '介绍：ANH4Lite Editor 扩展', run: exec('workbench.action.showAboutDialog', 'anh4lite') },
      { kind: 'action', id: 'help.aboutVsCode', label: '介绍：VS Code 桌面版', run: exec('workbench.action.showAboutDialog', 'vscode') },
    ],
  },
]);

const activeMenu = computed(() => menus.value.find((menu) => menu.id === openMenuId.value));
const dropdownStyle = computed(() => ({
  top: `${dropdownPos.value.top}px`,
  left: `${dropdownPos.value.left}px`,
}));

function positionFromTrigger(target: EventTarget | null) {
  const el = target instanceof HTMLElement ? target : null;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const estimatedWidth = 230;
  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const maxLeft = Math.max(6, viewportWidth - estimatedWidth - 6);
  dropdownPos.value = {
    top: Math.round(rect.bottom + 4),
    left: Math.round(Math.min(Math.max(6, rect.left), maxLeft)),
  };
}

function closeAll() {
  openMenuId.value = null;
}

function toggleMenu(id: string, event: MouseEvent) {
  if (openMenuId.value === id) {
    openMenuId.value = null;
    return;
  }
  positionFromTrigger(event.currentTarget);
  openMenuId.value = id;
}

function handleHover(id: string, event: MouseEvent) {
  if (openMenuId.value && openMenuId.value !== id) {
    positionFromTrigger(event.currentTarget);
    openMenuId.value = id;
  }
}

function runItem(item: MenuActionItem) {
  if (item.disabled) return;
  closeAll();
  void Promise.resolve(item.run()).catch((error) => {
    void codeWindow.showErrorMessage(`命令执行失败：${error instanceof Error ? error.message : String(error)}`);
  });
}

function onDocumentPointerDown(event: MouseEvent) {
  if (!openMenuId.value) return;
  const target = event.target as Node | null;
  if (target && (barRef.value?.contains(target) || dropdownRef.value?.contains(target))) {
    return;
  }
  closeAll();
}

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape' && openMenuId.value) {
    event.preventDefault();
    event.stopPropagation();
    closeAll();
  }
}

function onWindowResize() {
  if (openMenuId.value) closeAll();
}

onMounted(() => {
  window.addEventListener('pointerdown', onDocumentPointerDown);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', onWindowResize);
});

onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onDocumentPointerDown);
  window.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('resize', onWindowResize);
});
</script>

<style scoped>
.workbench-menubar {
  display: flex;
  align-items: center;
  gap: 2px;
  min-width: 0;
  flex: 0 1 auto;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -webkit-overflow-scrolling: touch;
  user-select: none;
}

.workbench-menubar::-webkit-scrollbar {
  display: none;
}

.workbench-menubar.is-compact {
  flex: 1 1 auto;
  gap: 1px;
}

.menubar-item {
  flex: 0 0 auto;
}

.menubar-trigger {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--vscode-foreground, var(--vscode-text));
  font-size: 12px;
  line-height: 24px;
  padding: 0 7px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.workbench-menubar.is-compact .menubar-trigger {
  padding: 0 5px;
  font-size: 12px;
}

.menubar-trigger:hover,
.menubar-item.is-open > .menubar-trigger {
  background: var(--vscode-list-hoverBackground, rgba(255, 255, 255, 0.1));
}
</style>

<style>
.menubar-dropdown {
  position: fixed;
  min-width: 216px;
  max-width: calc(100vw - 12px);
  max-height: min(75vh, 520px);
  overflow-y: auto;
  padding: 4px 0;
  border-radius: 6px;
  background: var(--vscode-sideBar-background, var(--vscode-sidebar-bg));
  color: var(--vscode-foreground, var(--vscode-text));
  border: 1px solid var(--vscode-border);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  z-index: 6500;
}

.menubar-action {
  appearance: none;
  border: 0;
  background: transparent;
  color: inherit;
  width: 100%;
  padding: 6px 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  font-size: 12px;
  line-height: 1.4;
  text-align: left;
  cursor: pointer;
}

.menubar-action:hover:not(:disabled) {
  background: var(--vscode-list-activeSelectionBackground, rgba(77, 171, 247, 0.2));
  color: var(--vscode-list-activeSelectionForeground, inherit);
}

.menubar-action:disabled {
  opacity: 0.42;
  cursor: default;
}

.menubar-action-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.menubar-action-shortcut {
  color: var(--vscode-muted, var(--vscode-descriptionForeground));
  font-size: 11px;
  flex-shrink: 0;
}

.menubar-separator {
  height: 1px;
  margin: 4px 8px;
  background: var(--vscode-border);
}
</style>
