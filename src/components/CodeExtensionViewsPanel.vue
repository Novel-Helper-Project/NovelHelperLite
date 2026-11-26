<template>
  <section class="extension-views">
    <q-select
      v-if="choices.length > 1"
      v-model="selected"
      class="view-switcher"
      :options="choices"
      emit-value
      map-options
      dense
      outlined
      aria-label="扩展视图"
    />
    <CodeTreeViewsPanel v-if="current?.kind === 'tree'" ref="treePanel" :active="active" :view-ids="[current.id]" />
    <template v-else-if="current?.kind === 'webview'">
      <div class="view-header">
        <span class="view-header-title">{{ current.entry.view?.title || current.label }}</span>
        <span v-if="current.entry.view?.description" class="text-caption view-header-desc">{{ current.entry.view.description }}</span>
        <q-badge v-if="current.entry.view?.badge" :label="current.entry.view.badge.value" :title="current.entry.view.badge.tooltip" />
        <q-btn v-for="action in actions" :key="action.id" flat dense round size="sm" :title="action.tooltip" :aria-label="action.title" :disable="!action.enabled" @click="runAction(action.id)">
          <CodeContributionIcon v-if="action.icon" :icon="action.icon" /><q-icon v-else name="more_horiz" />
        </q-btn>
        <q-btn v-if="menu.secondary.length" flat dense round size="sm" icon="more_vert" title="更多视图操作"><q-menu><EditorTitleMenu :actions="menu.secondary" @run="runAction($event.id, $event.alt)" /></q-menu></q-btn>
      </div>
      <q-linear-progress v-if="current.entry.loading" indeterminate />
      <div v-if="current.entry.error" role="alert" class="view-error">{{ current.entry.error }}<q-btn flat dense label="重试" @click="current.entry.resolve()" /></div>
    </template>
    <p v-else-if="!current" class="view-empty">没有已注册的扩展视图</p>
    <template v-for="entry in codeWebviewViews" :key="entry.id">
      <CodeWebviewFrame v-if="entry.view" :key="entry.view.id" :ref="value => rememberFrame(entry.id, value)" v-show="current?.kind === 'webview' && current.id === entry.id" class="view-frame" :owner="entry.view" :title="entry.view.title || resolveCodeViewDefinition(entry.id)?.name || entry.id" :visible="active && current?.kind === 'webview' && current.id === entry.id" @rendered="focusFrame" />
    </template>
  </section>
</template>
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch, type ComponentPublicInstance } from 'vue';
import { Notify, useQuasar } from 'quasar';
import { codeTreeViews, codeTreeRevision, requestedTreeView } from 'src/services/codeTreeViews';
import { codeWebviewViews, codeWebviewViewRevision, requestedWebviewView } from 'src/services/codeWebviewViews';
import { resolveCodeViewDefinition, resolveCodeViewMenu, type EditorTitleAction } from 'src/services/codeMenus';
import { commands } from 'src/services/codeApi';
import CodeTreeViewsPanel from './CodeTreeViewsPanel.vue';
import CodeWebviewFrame from './CodeWebviewFrame.vue';
import CodeContributionIcon from './CodeContributionIcon.vue';
import EditorTitleMenu from './EditorTitleMenu.vue';
const props = defineProps<{ active: boolean; excludeViewIds?: readonly string[]; containerId?: string | undefined; fallbackViewIds?: readonly string[] | undefined }>();
const selections = ref<Record<string, string>>({}), quasar = useQuasar();
const selected = computed({
  get: () => choices.value.find(view => view.id === selections.value[props.containerId ?? ''])?.id ?? choices.value[0]?.id ?? '',
  set: value => { selections.value = { ...selections.value, [props.containerId ?? '']: value }; },
});
const frames = new Map<string, InstanceType<typeof CodeWebviewFrame>>();
const treePanel = ref<InstanceType<typeof CodeTreeViewsPanel>>();
let pendingFocus = '';
const choices = computed(() => {
  void codeTreeRevision.value; void codeWebviewViewRevision.value;
  const visible = (id: string) => {
    const definition = resolveCodeViewDefinition(id);
    return !props.excludeViewIds?.includes(id) && definition?.visible !== false
      && (props.fallbackViewIds ? props.fallbackViewIds.includes(id)
        : props.containerId === undefined || definition?.containerId === props.containerId);
  };
  return [
    ...codeTreeViews.value.filter(view => visible(view.id)).map(view => ({ id: view.id, value: view.id, label: view.title || resolveCodeViewDefinition(view.id)?.name || view.id, kind: 'tree' as const })),
    ...codeWebviewViews.value.filter(view => visible(view.id)).map(entry => ({ id: entry.id, value: entry.id, label: entry.view?.title || resolveCodeViewDefinition(entry.id)?.name || entry.id, kind: 'webview' as const, entry })),
  ];
});
const current = computed(() => choices.value.find(view => view.id === selected.value) ?? choices.value[0]);
watch([current, () => props.active, codeWebviewViews], () => {
  for (const entry of codeWebviewViews.value) entry.setVisible(props.active && current.value?.kind === 'webview' && current.value.id === entry.id);
}, { immediate: true });
// A focus request can precede its container prop; a newer request supersedes it.
let pendingRequest: { id: string; focus: boolean } | undefined;
function applyPendingRequest() {
  const request = pendingRequest;
  if (!request || !choices.value.some(view => view.id === request.id)) return;
  pendingRequest = undefined; selected.value = request.id;
  pendingFocus = request.focus ? request.id : ''; void nextTick(focusFrame);
}
watch(requestedTreeView, request => {
  pendingRequest = request ? { id: request.id, focus: false } : undefined; applyPendingRequest();
}, { immediate: true });
watch(requestedWebviewView, request => {
  if (!request) return;
  pendingRequest = request; applyPendingRequest();
}, { immediate: true });
watch(choices, applyPendingRequest);
watch(() => props.active, () => { if (props.active) { void nextTick(focusFrame); } });
function rememberFrame(id: string, value: Element | ComponentPublicInstance | null) {
  if (value && 'focus' in value) frames.set(id, value as InstanceType<typeof CodeWebviewFrame>);
  else frames.delete(id);
}
function focusFrame() { if (pendingFocus && props.active && current.value?.id === pendingFocus && frames.get(pendingFocus)?.focus()) pendingFocus = ''; }
defineExpose({ async focus() {
  await nextTick();
  if (!props.active || !current.value) return;
  if (current.value.kind === 'tree') await treePanel.value?.focus?.();
  else { pendingFocus = current.value.id; focusFrame(); }
} });
const menu = computed(() => resolveCodeViewMenu(current.value?.id ?? '', undefined, { dark: quasar.dark.isActive }));
const actions = computed(() => menu.value.primary);
async function runAction(id: string, alt = false) {
  const currentMenu = resolveCodeViewMenu(current.value?.id ?? '', undefined, { dark: quasar.dark.isActive, alt });
  const flatten = (items: EditorTitleAction[]): EditorTitleAction[] => items.flatMap(item => [item, ...flatten(item.children ?? [])]);
  const action = flatten([...currentMenu.primary, ...currentMenu.secondary]).find(item => item.id === id);
  if (!action?.enabled || !action.command) return;
  try { await commands.executeCommand(action.command); }
  catch (error) { Notify.create({ type: 'negative', message: String(error) }); }
}
onBeforeUnmount(() => { for (const entry of codeWebviewViews.value) entry.setVisible(false); });
</script>
<style scoped>
.extension-views { height: 100%; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.view-switcher { flex-shrink: 0; margin: 6px 8px 4px; }
.view-switcher :deep(.q-field__control) { min-height: 30px; height: 30px; background: var(--vscode-input-background); }
.view-switcher :deep(.q-field__native), .view-switcher :deep(.q-field__marginal) { min-height: 30px; height: 30px; font-size: 12px; color: var(--vscode-input-foreground); }
.view-header { display: flex; align-items: center; gap: 4px; padding: 4px 8px; flex-wrap: nowrap; flex-shrink: 0; min-height: 30px; border-bottom: 1px solid var(--vscode-border); font-size: 12px; }
.view-header-title { font-weight: 600; margin-right: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.view-header-desc { color: var(--vscode-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.view-error { padding: 8px 10px; font-size: 12px; color: #e36a76; }
.view-empty { padding: 12px; margin: 0; font-size: 12px; color: var(--vscode-muted); }
.view-frame { flex: 1; min-height: 0; width: 100%; }
</style>
