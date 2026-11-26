<template>
  <div class="editor-workbench" @keydown="handleShortcut">
    <div
      ref="canvas"
      class="workbench-canvas"
      :style="canvasStyle"
      @dragend.capture="dropTarget = null"
      @drop.capture="clearDropLater"
    >
      <div
        v-for="group in geometry.groups"
        :key="group.id"
        class="group-slot"
        :class="{ 'is-single': geometry.groups.length === 1 }"
        :data-group-id="group.id"
        :style="rectStyle(group.rect)"
        @dragover="dragOver($event, group.id)"
        @dragleave="leaveGroup($event)"
        @drop="drop($event, group.id)"
      >
        <MonacoEditorPane :group-id="group.id" />
        <div
          v-if="dropTarget?.groupId === group.id"
          class="drop-preview"
          :class="`drop-${dropTarget.direction}`"
        />
      </div>
      <div
        v-for="divider in geometry.dividers"
        :key="divider.id"
        class="split-divider"
        :class="divider.axis"
        :style="rectStyle(divider.rect)"
        role="separator"
        tabindex="0"
        :aria-orientation="divider.axis === 'horizontal' ? 'vertical' : 'horizontal'"
        aria-label="调整编辑器分屏大小"
        :aria-valuenow="Math.round(divider.ratio * 100)"
        :aria-valuemin="8"
        :aria-valuemax="92"
        @pointerdown="startResize($event, divider)"
        @pointermove="resize($event)"
        @pointerup="endResize($event)"
        @pointercancel="endResize($event)"
        @lostpointercapture="resizing = null"
        @dblclick="store.resizeEditorSplit(divider.id, 0.5)"
        @keydown="resizeByKey($event, divider)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import MonacoEditorPane from './MonacoEditorPane.vue';
import { useWorkspaceStore } from 'src/stores/workspace';
import {
  layoutGeometry,
  minimumLayoutSize,
  type LayoutRect,
  type SplitDirection,
} from 'src/services/editorGroupLayout';
import { readTabDrag, TAB_DRAG_TYPE } from 'src/services/editorTabDrag';
import { commands } from 'src/services/codeApi';
import { registerCodeGroupCommands } from 'src/services/codeGroupCommands';

const store = useWorkspaceStore();
const canvas = ref<HTMLDivElement | null>(null);
const geometry = computed(() => layoutGeometry(store.state.editorGroups.root));
const minimum = computed(() => minimumLayoutSize(store.state.editorGroups.root));
type Divider = ReturnType<typeof layoutGeometry>['dividers'][number];
const resizing = ref<{ divider: Divider; pointerId: number; width: number; height: number } | null>(
  null,
);
const canvasStyle = computed(() =>
  resizing.value
    ? {
        width: `${resizing.value.width}px`,
        height: `${resizing.value.height}px`,
        minWidth: '0px',
        minHeight: '0px',
      }
    : { minWidth: `${minimum.value.width}px`, minHeight: `${minimum.value.height}px` },
);
const dropTarget = ref<{ groupId: string; direction: SplitDirection | 'center' } | null>(null);
const rectStyle = (rect: LayoutRect) => ({
  left: `${rect.x * 100}%`,
  top: `${rect.y * 100}%`,
  width: `${rect.width * 100}%`,
  height: `${rect.height * 100}%`,
});

function startResize(event: PointerEvent, divider: Divider) {
  if (event.button !== 0) return;
  event.preventDefault();
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  const box = canvas.value!.getBoundingClientRect();
  resizing.value = { divider, pointerId: event.pointerId, width: box.width, height: box.height };
}
function resize(event: PointerEvent) {
  const current = resizing.value,
    box = canvas.value?.getBoundingClientRect();
  if (!current || current.pointerId !== event.pointerId || !box) return;
  const { divider } = current,
    horizontal = divider.axis === 'horizontal';
  const position = horizontal
    ? (event.clientX - box.left) / box.width
    : (event.clientY - box.top) / box.height;
  const origin = horizontal ? divider.bounds.x : divider.bounds.y;
  const extent = horizontal ? divider.bounds.width : divider.bounds.height;
  store.resizeEditorSplit(divider.id, (position - origin) / extent);
}
function endResize(event: PointerEvent) {
  if (resizing.value?.pointerId !== event.pointerId) return;
  resizing.value = null;
  (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
}
function resizeByKey(event: KeyboardEvent, divider: Divider) {
  const decrease = divider.axis === 'horizontal' ? 'ArrowLeft' : 'ArrowUp';
  const increase = divider.axis === 'horizontal' ? 'ArrowRight' : 'ArrowDown';
  if (![decrease, increase, 'Home'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  store.resizeEditorSplit(
    divider.id,
    event.key === 'Home' ? 0.5 : divider.ratio + (event.key === decrease ? -0.025 : 0.025),
  );
}
function dragOver(event: DragEvent, groupId: string) {
  if (!event.dataTransfer?.types.includes(TAB_DRAG_TYPE)) return;
  event.preventDefault();
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width,
    y = (event.clientY - box.top) / box.height;
  const edges: { direction: SplitDirection; distance: number }[] = [
    { direction: 'left', distance: x },
    { direction: 'right', distance: 1 - x },
    { direction: 'up', distance: y },
    { direction: 'down', distance: 1 - y },
  ];
  const edge = edges.sort((a, b) => a.distance - b.distance)[0]!;
  dropTarget.value = { groupId, direction: edge.distance < 0.22 ? edge.direction : 'center' };
  event.dataTransfer.dropEffect = event.ctrlKey || event.metaKey ? 'copy' : 'move';
}
function leaveGroup(event: DragEvent) {
  const element = event.currentTarget as HTMLElement;
  if (!(event.relatedTarget instanceof Node) || !element.contains(event.relatedTarget))
    dropTarget.value = null;
}
function clearDropLater() {
  queueMicrotask(() => {
    dropTarget.value = null;
  });
}
function drop(event: DragEvent, groupId: string) {
  const data = readTabDrag(event, store.state.workspaceId),
    target = dropTarget.value;
  dropTarget.value = null;
  if (!data || !target || target.groupId !== groupId) return;
  event.preventDefault();
  if (!store.state.editorGroups.groups[data.groupId]?.tabs.some((tab) => tab.fileUid === data.uid))
    return;
  const destination =
    target.direction === 'center'
      ? groupId
      : store.splitEditorGroup(groupId, target.direction, false);
  if (destination)
    store.moveEditorTab(data.uid, data.groupId, destination, event.ctrlKey || event.metaKey);
}
function split(direction: SplitDirection) {
  void commands.executeCommand(`workbench.action.splitEditor${direction[0]!.toUpperCase()}${direction.slice(1)}`);
}
function handleShortcut(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.code !== 'Backslash' || event.shiftKey) return;
  event.preventDefault();
  event.stopPropagation();
  split(event.altKey ? 'down' : 'right');
}
const registrations = [
  registerCodeGroupCommands(),
];
watch(
  () => store.state.editorGroups.activeGroupId,
  async (id) => {
    await nextTick();
    const slot = Array.from(
      canvas.value?.querySelectorAll<HTMLElement>('[data-group-id]') ?? [],
    ).find((element) => element.dataset.groupId === id);
    slot?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  },
);
onBeforeUnmount(() => registrations.forEach((registration) => registration.dispose()));
</script>

<style scoped>
.editor-workbench {
  flex: 1;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}
.workbench-canvas {
  position: relative;
  width: 100%;
  height: 100%;
}
.group-slot {
  position: absolute;
  padding: 2px;
  box-sizing: border-box;
  overflow: hidden;
}
.group-slot.is-single {
  padding: 0;
}
.split-divider {
  position: absolute;
  z-index: 5;
  touch-action: none;
  background: var(--vscode-border, #444);
}
.split-divider.horizontal {
  width: 6px !important;
  transform: translateX(-3px);
  cursor: col-resize;
}
.split-divider.vertical {
  height: 6px !important;
  transform: translateY(-3px);
  cursor: row-resize;
}
.split-divider:hover,
.split-divider:focus {
  background: var(--q-primary, #007acc);
  outline: none;
}
.drop-preview {
  position: absolute;
  inset: 3px;
  background: #007acc44;
  border: 2px solid #007acc;
  pointer-events: none;
  z-index: 4;
}
.drop-left {
  right: 50%;
}
.drop-right {
  left: 50%;
}
.drop-up {
  bottom: 50%;
}
.drop-down {
  top: 50%;
}
</style>
