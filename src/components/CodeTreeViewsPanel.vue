<template>
  <div ref="treeRoot" class="code-trees" tabindex="-1" :data-revision="codeTreeRevision">
    <q-select
      v-if="views.length > 1"
      v-model="selected"
      class="tree-view-switcher"
      :options="choices"
      emit-value
      map-options
      dense
      outlined
      aria-label="扩展视图"
    />
    <div v-if="view" class="tree-toolbar">
      <span class="tree-title">{{ viewTitle }}</span
      ><span v-if="view.description" class="text-caption">{{ view.description }}</span>
      <q-badge v-if="view.badge" :label="view.badge.value" :title="view.badge.tooltip" />
      <q-btn
        v-for="action in titleActions.primary"
        :key="action.id"
        flat
        round
        dense
        :title="action.tooltip"
        :aria-label="action.title"
        :disable="!action.enabled"
        @click="runAction(action.id)"
        ><CodeContributionIcon v-if="action.icon" :icon="action.icon" /><q-icon
          v-else
          name="more_horiz"
      /></q-btn>
      <q-btn
        v-if="titleActions.secondary.length"
        flat
        round
        dense
        icon="more_vert"
        title="更多视图操作"
        ><q-menu
          ><EditorTitleMenu
            :actions="titleActions.secondary"
            @run="runAction($event.id, undefined, $event.alt)" /></q-menu
      ></q-btn>
      <q-btn
        v-if="view.options.showCollapseAll"
        flat
        round
        dense
        icon="unfold_less"
        title="折叠全部"
        aria-label="折叠全部"
        @click="view.collapseAll()"
      />
    </div>
    <div v-if="!view" class="tree-message">没有已注册的扩展视图</div>
    <template v-else>
      <div
        v-if="view.options.dragAndDropController?.handleDrop && (pendingTransfer?.valid || view.selection.length > 0)"
        class="tree-transfer-toolbar"
      >
        <template v-if="pendingTransfer?.valid">
          <span role="status">已选取 {{ transferCount }} 项，请选择放置目标</span>
          <q-btn flat dense label="放到根级" @click="placeTransfer()" />
          <q-btn flat dense label="取消" @click="cancelTransfer" />
        </template>
        <q-btn
          v-else
          flat
          dense
          icon="drive_file_move"
          label="移动所选项"
          :disable="!view.selection.length"
          @click="pickTransfer()"
        />
      </div>
      <div v-if="viewMessage" class="tree-message">
        <CodeMarkdown :content="viewMessage" />
      </div>
      <q-linear-progress v-if="view.loading" indeterminate />
      <div v-if="view.error" role="alert" class="text-negative tree-message">
        {{ view.error }}<q-btn flat label="重试" @click="view.refresh()" />
      </div>
      <div v-if="!view.loading && !view.error && !rows.length" class="tree-message">
        <CodeViewWelcome v-if="welcome.length" :view-id="view.id" />
        <template v-else-if="!viewMessage">暂无内容</template>
      </div>
      <div
        role="tree"
        :aria-label="viewTitle"
        :aria-multiselectable="view.options.canSelectMany"
        :aria-busy="view.loading"
        class="tree-rows"
        @dragover.self="dragOver($event)"
        @drop.self="dropBrowser($event)"
      >
        <div v-for="{ node, depth } in rows" :key="node.key">
          <div
            :ref="(element) => remember(element, node.key)"
            role="treeitem"
            class="tree-row"
            :class="{
              selected: view.selection.includes(node.element),
              'drop-target': dropTarget === node.key,
            }"
            :draggable="!!view.options.dragAndDropController"
            :style="{ paddingLeft: `${depth * 14 + 4}px` }"
            :aria-level="depth + 1"
            :aria-expanded="Number(node.item.collapsibleState) ? node.expanded : undefined"
            :aria-selected="view.selection.includes(node.element)"
            :aria-label="node.item.accessibilityInformation?.label || label(node)"
            :title="
              typeof node.item.tooltip === 'string'
                ? node.item.tooltip
                : node.item.tooltip
                  ? undefined
                  : label(node)
            "
            :tabindex="focused === node.key || (!focused && rows[0]?.node === node) ? 0 : -1"
            @focus="focused = node.key"
            @click="activate(node, $event)"
            @keydown="keydown($event, node)"
            @dragstart.stop="startBrowserDrag($event, node)"
            @dragend.stop="endBrowserDrag"
            @dragover.stop="dragOver($event, node)"
            @dragleave.stop="dropTarget = ''"
            @drop.stop="dropBrowser($event, node)"
          >
            <button
              class="tree-expander"
              type="button"
              :aria-label="node.expanded ? '折叠' : '展开'"
              :disabled="!Number(node.item.collapsibleState)"
              tabindex="-1"
              @click.stop="view.toggle(node)"
            >
              <q-spinner v-if="node.loading" size="14px" /><q-icon
                v-else-if="Number(node.item.collapsibleState)"
                :name="node.expanded ? 'expand_more' : 'chevron_right'"
                size="16px"
              />
            </button>
            <CodeResourceIcon
              :icon="node.item.iconPath"
              :fallback="Number(node.item.collapsibleState) ? '$(folder)' : '$(symbol-field)'"
            />
            <input
              v-if="node.item.checkboxState !== undefined"
              type="checkbox"
              :checked="
                Number(
                  typeof node.item.checkboxState === 'object'
                    ? node.item.checkboxState.state
                    : node.item.checkboxState,
                ) === 1
              "
              :aria-label="label(node)"
              tabindex="-1"
              @click.stop
              @change="view.setCheckbox(node, ($event.target as HTMLInputElement).checked ? 1 : 0)"
            />
            <span class="tree-label"><CodeTextWithIcons :text="label(node)" /></span
            ><span v-if="node.item.description" class="tree-description">{{
              node.item.description === true ? node.item.resourceUri?.path : node.item.description
            }}</span>
            <span class="tree-row-actions">
              <q-btn
                v-if="pendingTransfer?.valid"
                flat
                dense
                round
                size="xs"
                icon="move_down"
                :title="`放到 ${label(node)}`"
                :aria-label="`放到 ${label(node)}`"
                @click.stop="placeTransfer(node)"
              />
              <q-btn
                v-for="action in inlineActions(node)"
                :key="action.id"
                flat
                dense
                round
                size="xs"
                :title="action.tooltip"
                :aria-label="action.title"
                :disable="!action.enabled"
                @click.stop="runAction(action.id, node)"
                ><CodeContributionIcon v-if="action.icon" :icon="action.icon" /><q-icon
                  v-else
                  name="more_horiz"
              /></q-btn>
            </span>
            <q-tooltip
              v-if="node.item.tooltip && typeof node.item.tooltip !== 'string'"
              class="tree-markdown-tooltip"
              :delay="400"
            >
              <CodeMarkdown :content="node.item.tooltip" />
            </q-tooltip>
            <q-menu context-menu
              ><EditorTitleMenu
                :actions="contextActions(node)"
                @run="runAction($event.id, node, $event.alt)"
            /></q-menu>
          </div>
          <div v-if="node.error" class="tree-message text-negative" role="alert">
            {{ node.error }}<q-btn flat dense label="重试" @click="view.toggle(node, true)" />
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
  type ComponentPublicInstance,
} from 'vue';
import { Notify, useQuasar } from 'quasar';
import {
  codeTreeViews,
  codeTreeRevision,
  requestedTreeView,
  type CodeTreeNode,
} from 'src/services/codeTreeViews';
import type { CodeTreeDrag } from 'src/services/codeTreeDragAndDrop';
import { commands } from 'src/services/codeApi';
import { resolveCodeViewDefinition, resolveCodeViewMenu, resolveCodeViewWelcome, type EditorTitleAction } from 'src/services/codeMenus';
import CodeContributionIcon from './CodeContributionIcon.vue';
import CodeResourceIcon from './CodeResourceIcon.vue';
import CodeTextWithIcons from './CodeTextWithIcons.vue';
import EditorTitleMenu from './EditorTitleMenu.vue';
import CodeMarkdown from './CodeMarkdown.vue';
import CodeViewWelcome from './CodeViewWelcome.vue';
const props = defineProps<{ active: boolean; viewIds?: readonly string[]; excludeViewIds?: readonly string[] }>();
const pendingTransfer = shallowRef<CodeTreeDrag>();
const treeRoot = ref<HTMLElement>();
const transferCount = ref(0),
  dropTarget = ref('');
let browserTransfer: CodeTreeDrag | undefined;
const quasar = useQuasar(),
  selected = ref(''),
  focused = ref('');
const views = computed(() => {
  void codeTreeRevision.value;
  return codeTreeViews.value.filter(view => (!props.viewIds || props.viewIds.includes(view.id)) && !props.excludeViewIds?.includes(view.id) && resolveCodeViewDefinition(view.id)?.visible !== false);
});
const choices = computed(() => {
  void codeTreeRevision.value;
  return views.value.map((view) => ({ label: view.title || resolveCodeViewDefinition(view.id)?.name || view.id, value: view.id }));
});
const view = computed(
  () => views.value.find((view) => view.id === selected.value) ?? views.value[0],
);
const viewTitle = computed(() => { void codeTreeRevision.value; return view.value?.title || resolveCodeViewDefinition(view.value?.id ?? '')?.name || view.value?.id; });
const viewMessage = computed(() => {
  void codeTreeRevision.value;
  const message = view.value?.message;
  return typeof message === 'string' ? message || undefined : message?.value ? message : undefined;
});
const welcome = computed(() => view.value && !viewMessage.value ? resolveCodeViewWelcome(view.value.id) : []);
const rows = computed(() => {
  void codeTreeRevision.value;
  const rows: { node: CodeTreeNode<unknown>; depth: number }[] = [];
  const walk = (nodes: CodeTreeNode<unknown>[], depth: number) => {
    for (const node of nodes) {
      rows.push({ node, depth });
      if (node.expanded) walk(node.children ?? [], depth + 1);
    }
  };
  walk(view.value?.roots ?? [], 0);
  return rows;
});
watch(rows, (rows) => {
  if (!rows.some((row) => row.node.key === focused.value)) focused.value = rows[0]?.node.key ?? '';
});
watch(
  [view, () => props.active],
  ([current, active], [previous]) => {
    cancelTransfer();
    endBrowserDrag();
    if (previous && previous !== current) previous.setVisible(false);
    for (const candidate of views.value) candidate.setVisible(candidate === current && active);
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  cancelTransfer();
  endBrowserDrag();
  view.value?.setVisible(false);
});
const elements = new Map<string, HTMLElement>();
function remember(element: Element | ComponentPublicInstance | null, key: string) {
  if (element instanceof HTMLElement) elements.set(key, element);
  else elements.delete(key);
}
const focus = async (node: CodeTreeNode<unknown>) => {
  focused.value = node.key;
  await nextTick();
  elements.get(node.key)?.focus();
  elements.get(node.key)?.scrollIntoView({ block: 'nearest' });
};
async function focusView() {
  const node = rows.value.find(row => row.node.key === focused.value)?.node ?? rows.value[0]?.node;
  if (node) await focus(node);
  else { await nextTick(); treeRoot.value?.focus(); }
}
defineExpose({ focus: focusView });
let consumedRequest: unknown;
watch([requestedTreeView, views, () => props.active], async ([request]) => {
  if (!request || request === consumedRequest || !props.active || !views.value.some(view => view.id === request.id)) return;
  consumedRequest = request;
  selected.value = request.id;
  await nextTick();
  if (requestedTreeView.value !== request || !props.active || view.value?.id !== request.id) return;
  if (request.focus) {
    const node = rows.value.find((row) => row.node.key === request.key)?.node;
    if (node) await focus(node);
    else if (!request.key) await focusView();
  } else elements.get(request.key)?.scrollIntoView({ block: 'nearest' });
}, { immediate: true });
const label = (node: CodeTreeNode<unknown>) =>
  typeof node.item.label === 'string'
    ? node.item.label
    : (node.item.label?.label ?? node.item.resourceUri?.path.split('/').at(-1) ?? '');
const titleActions = computed(() =>
  resolveCodeViewMenu(view.value?.id ?? '', undefined, { dark: quasar.dark.isActive }),
);
const itemActions = (node: CodeTreeNode<unknown>) => {
  const menu = resolveCodeViewMenu(
    view.value?.id ?? '',
    node.item.contextValue,
    { dark: quasar.dark.isActive },
    'view/item/context',
  );
  return [...menu.primary, ...menu.secondary];
};
const inlineActions = (node: CodeTreeNode<unknown>) =>
  itemActions(node).filter((action) => action.group.split('@')[0] === 'inline');
const contextActions = (node: CodeTreeNode<unknown>) =>
  itemActions(node).filter((action) => action.group.split('@')[0] !== 'inline');
const report = (error: unknown) => {
  Notify.create({ type: 'negative', message: String(error) });
};
function cancelTransfer() {
  pendingTransfer.value?.cancel();
  pendingTransfer.value = undefined;
}
function pickTransfer() {
  cancelTransfer();
  const current = view.value;
  const node = rows.value.find((row) => current?.selection.includes(row.node.element))?.node;
  if (!current || !node) return;
  pendingTransfer.value = current.beginDrag(node);
  transferCount.value = current.selection.length;
  void pendingTransfer.value?.ready.catch(report);
}
async function placeTransfer(node?: CodeTreeNode<unknown>) {
  const transfer = pendingTransfer.value,
    current = view.value;
  if (!transfer || !current) return;
  pendingTransfer.value = undefined;
  try {
    await current.drop(node, transfer);
  } catch (error) {
    report(error);
  } finally {
    transfer.cancel();
  }
}
function startBrowserDrag(event: DragEvent, node: CodeTreeNode<unknown>) {
  if (!event.dataTransfer) return;
  endBrowserDrag();
  cancelTransfer();
  browserTransfer = view.value?.beginDrag(node);
  if (!browserTransfer) {
    event.preventDefault();
    return;
  }
  browserTransfer.writeBrowserTransfer(event.dataTransfer);
  void browserTransfer.ready.catch(report);
}
function endBrowserDrag() {
  browserTransfer?.endBrowserDrag();
  browserTransfer = undefined;
  dropTarget.value = '';
}
function dragOver(event: DragEvent, node?: CodeTreeNode<unknown>) {
  if (!event.dataTransfer || !view.value?.acceptsDrop(Array.from(event.dataTransfer.types))) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  dropTarget.value = node?.key ?? '';
}
async function dropBrowser(event: DragEvent, node?: CodeTreeNode<unknown>) {
  dropTarget.value = '';
  if (!event.dataTransfer || !view.value?.acceptsDrop(Array.from(event.dataTransfer.types))) return;
  event.preventDefault();
  try {
    await view.value.drop(node, event.dataTransfer);
  } catch (error) {
    report(error);
  }
}
async function activate(node: CodeTreeNode<unknown>, event: MouseEvent | KeyboardEvent) {
  const current = view.value;
  if (!current) return;
  current.select(node, event.ctrlKey || event.metaKey);
  if (pendingTransfer.value?.valid) return;
  if (node.item.command) {
    try {
      await commands.executeCommand(
        node.item.command.command,
        ...(node.item.command.arguments ?? []),
      );
    } catch (error) {
      report(error);
    }
  } else await current.toggle(node);
}
async function runAction(id: string, node?: CodeTreeNode<unknown>, alt = false) {
  const menu = resolveCodeViewMenu(
    view.value?.id ?? '',
    node?.item.contextValue,
    { alt, dark: quasar.dark.isActive },
    node ? 'view/item/context' : 'view/title',
  );
  const flatten = (items: EditorTitleAction[]): EditorTitleAction[] =>
    items.flatMap((item) => [item, ...flatten(item.children ?? [])]);
  const action = flatten([...menu.primary, ...menu.secondary]).find((action) => action.id === id);
  if (!action?.enabled || !action.command) return;
  try {
    await commands.executeCommand(action.command, ...(node ? [node.element] : []));
  } catch (error) {
    report(error);
  }
}
async function keydown(event: KeyboardEvent, node: CodeTreeNode<unknown>) {
  if (
    event.isComposing ||
    !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter', ' '].includes(
      event.key,
    )
  )
    return;
  event.preventDefault();
  event.stopPropagation();
  const index = rows.value.findIndex((row) => row.node === node);
  if (event.key === 'Enter' || event.key === ' ') {
    await activate(node, event);
    return;
  }
  if (event.key === 'ArrowLeft') {
    if (node.expanded) await view.value?.toggle(node, false);
    else if (node.parent) await focus(node.parent);
    return;
  }
  if (event.key === 'ArrowRight') {
    if (!node.expanded) await view.value?.toggle(node, true);
    else if (node.children?.[0]) await focus(node.children[0]);
    return;
  }
  const target =
    event.key === 'Home'
      ? rows.value[0]
      : event.key === 'End'
        ? rows.value.at(-1)
        : rows.value[index + (event.key === 'ArrowDown' ? 1 : -1)];
  if (target) await focus(target.node);
}
</script>
<style scoped>
.code-trees {
  display: flex;
  flex-direction: column;
  flex: 1;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  padding: 0;
}
.tree-view-switcher {
  flex-shrink: 0;
  margin: 6px 8px 4px;
}
.tree-view-switcher :deep(.q-field__control) {
  min-height: 30px;
  height: 30px;
  background: var(--vscode-input-background);
}
.tree-view-switcher :deep(.q-field__native),
.tree-view-switcher :deep(.q-field__marginal) {
  min-height: 30px;
  height: 30px;
  font-size: 12px;
  color: var(--vscode-input-foreground);
}
.tree-toolbar {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  min-height: 30px;
  padding: 2px 6px 2px 10px;
  border-bottom: 1px solid var(--vscode-border);
  font-size: 12px;
}
.tree-title {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tree-message {
  padding: 10px;
  font-size: 12px;
  color: var(--vscode-muted);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
:global(.tree-markdown-tooltip) {
  max-width: min(480px, calc(100vw - 24px));
  max-height: min(560px, 75vh);
  overflow: auto;
  pointer-events: auto;
  color: var(--vscode-editor-foreground, #dfe3ea);
  background: var(--vscode-sideBar-background, #1b1f26);
  border: 1px solid var(--vscode-sideBar-border, #2c333d);
}
.tree-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 26px;
  min-width: 0;
  padding: 1px 6px 1px 4px;
  border-radius: 4px;
  font-size: 13px;
  cursor: pointer;
  outline-offset: -1px;
}
.tree-row:hover {
  background: var(--vscode-list-hoverBackground);
}
.tree-row.selected {
  background: var(--vscode-list-activeSelectionBackground);
  color: var(--vscode-list-activeSelectionForeground);
}
.tree-row.drop-target {
  outline: 1px solid var(--vscode-focusBorder, #409eff);
}
.tree-transfer-toolbar {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  flex-shrink: 0;
  padding: 2px 8px;
  font-size: 12px;
  border-bottom: 1px solid var(--vscode-border);
  background: var(--vscode-list-hoverBackground);
}
.tree-transfer-toolbar > span {
  flex: 1;
}
.tree-rows {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 4px;
}
.tree-expander {
  border: 0;
  color: inherit;
  background: transparent;
  width: 18px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  flex-shrink: 0;
  cursor: pointer;
}
.tree-label {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tree-description {
  flex: 1 1 auto;
  min-width: 0;
  margin-left: 6px;
  color: var(--vscode-muted);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tree-row-actions {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}
@media (hover: hover) and (pointer: fine) {
  .tree-row-actions {
    opacity: 0;
    transition: opacity 0.12s ease;
  }
  .tree-row:hover .tree-row-actions,
  .tree-row:focus-within .tree-row-actions,
  .tree-row.selected .tree-row-actions {
    opacity: 1;
  }
}
</style>
