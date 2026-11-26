<template>
  <q-dialog
    :model-value="!!request"
    :no-backdrop-dismiss="request?.ignoreFocusOut ?? false"
    :no-focus="isTouchPicker"
    position="top"
    @update:model-value="
      (value) => {
        if (!value) request?.cancel();
      }
    "
  >
    <q-card v-if="request" class="quick-input" @keydown="keydown">
      <q-card-section class="q-pa-sm quick-input-header">
        <div
          v-if="request.title || titleButtons.length || request.step || request.kind === 'pick'"
          class="row items-center q-pb-xs"
        >
          <div class="col text-subtitle2">
            <CodeTextWithIcons :text="request.title || (request.kind === 'pick' ? '快速选择' : '')" /><span
              v-if="request.step"
              class="text-caption q-ml-sm"
              >{{ request.step
              }}<template v-if="request.totalSteps"> / {{ request.totalSteps }}</template></span
            >
          </div>
          <CodeQuickInputButton
            v-for="(button, index) in titleButtons"
            :key="index"
            :button="button"
            :disabled="!request.enabled"
            @trigger="request.triggerButton(button)"
          />
          <q-btn
            flat
            round
            dense
            size="sm"
            icon="close"
            aria-label="关闭"
            class="q-ml-xs quick-close-btn"
            @click="request.cancel()"
            @touchend.prevent="request.cancel()"
          />
        </div>
        <div class="row items-center no-wrap q-gutter-xs">
          <q-input
            :key="request.id"
            ref="input"
            :model-value="request.value"
            :type="request.password ? 'password' : 'text'"
            :placeholder="request.placeholder"
            :aria-label="request.title || request.placeholder || '命令与输入'"
            outlined
            dense
            class="col"
            :disable="!request.enabled"
            :autofocus="!isTouchPicker"
            autocomplete="off"
            @update:model-value="request.change(String($event ?? ''))"
            ><template v-if="inputButtons.length" #append
              ><CodeQuickInputButton
                v-for="(button, index) in inputButtons"
                :key="index"
                :button="button"
                :disabled="!request.enabled"
                @trigger="request.triggerButton(button)" /></template
          ></q-input>
          <CodeQuickInputButton
            v-for="(button, index) in inlineButtons"
            :key="index"
            :button="button"
            :disabled="!request.enabled"
            @trigger="request.triggerButton(button)"
          />
        </div>
        <div v-if="request.prompt" class="text-caption q-pt-xs">{{ request.prompt }}</div>
        <q-linear-progress v-if="request.busy" indeterminate class="q-mt-xs" />
        <div
          v-if="request.error"
          role="alert"
          class="q-pt-xs"
          :class="
            request.validationSeverity === 3
              ? 'text-negative'
              : request.validationSeverity === 2
                ? 'text-warning'
                : 'text-info'
          "
        >
          {{ request.error }}
        </div>
      </q-card-section>
      <q-list
        v-if="request.kind === 'pick'"
        ref="listRef"
        class="quick-items scroll"
        role="listbox"
        :aria-multiselectable="request.canPickMany"
      >
        <template v-for="{ item, index } in items" :key="index">
          <q-item-label v-if="item.kind === -1" header>{{ item.label }}</q-item-label>
          <q-item
            v-else
            :ref="(element) => rememberItem(element, index)"
            clickable
            class="quick-item"
            :active="request.active === index"
            :disable="item.disabled || !request.enabled"
            role="option"
            :aria-selected="
              request.canPickMany ? request.selected.includes(index) : request.active === index
            "
            @click="onItemClick(index)"
            @touchstart.passive="onItemTouchStart($event, index)"
            @touchend="onItemTouchEnd($event, index, !!item.disabled)"
          >
            <q-item-section v-if="request.canPickMany" side
              ><q-checkbox
                :model-value="request.selected.includes(index)"
                tabindex="-1"
                :disable="!request.enabled"
                @update:model-value="request.choose(index)"
                @click.stop
            /></q-item-section>
            <q-item-section
              ><q-item-label><CodeTextWithIcons :text="item.label" /></q-item-label
              ><q-item-label v-if="item.description" caption
                ><CodeTextWithIcons :text="item.description" /></q-item-label
              ><q-item-label v-if="item.detail" caption
                ><CodeTextWithIcons :text="item.detail" /></q-item-label
            ></q-item-section>
            <q-item-section v-if="item.buttons?.length" side
              ><div class="row no-wrap">
                <CodeQuickInputButton
                  v-for="(button, buttonIndex) in item.buttons"
                  :key="buttonIndex"
                  :button="button"
                  :disabled="!request.enabled"
                  @trigger="request.triggerItemButton?.(index, button)"
                /></div
            ></q-item-section>
          </q-item>
        </template>
        <q-item v-if="!items.length && !request.busy"
          ><q-item-section>没有匹配项</q-item-section></q-item
        >
      </q-list>
      <q-card-actions v-if="request.kind === 'input' || request.canPickMany" align="right"
        ><q-btn flat label="取消" @click="request.cancel" /><q-btn
          color="primary"
          label="确定"
          :loading="request.busy && !request.mutable"
          :disable="!request.enabled || (!!request.error && request.validationSeverity === 3)"
          @click="request.accept"
      /></q-card-actions>
      <div v-else class="text-caption text-grey q-px-sm q-py-xs quick-footer">
        点击或 ↑↓ 选择 · Enter 执行 · Esc 取消
      </div>
    </q-card>
  </q-dialog>
</template>
<script setup lang="ts">
import { computed, nextTick, ref, watch, type ComponentPublicInstance } from 'vue';
import { QInput } from 'quasar';
import CodeQuickInputButton from './CodeQuickInputButton.vue';
import CodeTextWithIcons from './CodeTextWithIcons.vue';
import {
  quickInput as request,
  quickInputItems,
  moveQuickInput,
} from 'src/services/codeQuickInput';
const input = ref<QInput | null>(null);
const listRef = ref<ComponentPublicInstance | HTMLElement | null>(null);
const items = computed(() => (request.value ? quickInputItems(request.value) : []));
const isCoarsePointer = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches ||
    ('ontouchstart' in window && navigator.maxTouchPoints > 0));
const isTouchPicker = computed(() => request.value?.kind === 'pick' && isCoarsePointer());
const titleButtons = computed(
  () =>
    request.value?.buttons.filter((button) => !button.location || Number(button.location) === 1) ??
    [],
);
const inlineButtons = computed(
  () => request.value?.buttons.filter((button) => Number(button.location) === 2) ?? [],
);
const inputButtons = computed(
  () => request.value?.buttons.filter((button) => Number(button.location) === 3) ?? [],
);
const itemElements = new Map<number, HTMLElement>();
function rememberItem(element: Element | ComponentPublicInstance | null, index: number) {
  const node = element && '$el' in element ? (element.$el as unknown) : element;
  if (node instanceof HTMLElement) itemElements.set(index, node);
  else itemElements.delete(index);
}

let pendingTouch:
  | { index: number; x: number; y: number; scrollTop: number }
  | null = null;
let lastTouchChooseAt = 0;

function getListScrollTop(): number {
  const raw = listRef.value;
  const el = raw && '$el' in raw ? (raw.$el as unknown) : raw;
  return el instanceof HTMLElement ? el.scrollTop : 0;
}

function onItemTouchStart(event: TouchEvent, index: number) {
  const touch = event.touches[0];
  if (!touch) return;
  pendingTouch = {
    index,
    x: touch.clientX,
    y: touch.clientY,
    scrollTop: getListScrollTop(),
  };
}

function onItemTouchEnd(event: TouchEvent, index: number, disabled: boolean) {
  const start = pendingTouch;
  pendingTouch = null;
  if (!start || start.index !== index || disabled || !request.value?.enabled) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('.q-checkbox, button, .q-btn')) return;
  const touch = event.changedTouches[0];
  if (!touch) return;
  const dx = Math.abs(touch.clientX - start.x);
  const dy = Math.abs(touch.clientY - start.y);
  const dScroll = Math.abs(getListScrollTop() - start.scrollTop);
  if (dx < 12 && dy < 12 && dScroll < 6) {
    event.preventDefault();
    lastTouchChooseAt = Date.now();
    request.value.choose(index);
  }
}

function onItemClick(index: number) {
  if (Date.now() - lastTouchChooseAt < 400) return;
  request.value?.choose(index);
}

watch([() => request.value?.id, () => request.value?.valueSelection], async () => {
  await nextTick();
  if (!request.value) return;
  if (isTouchPicker.value && !request.value.valueSelection) return;
  input.value?.focus();
  const element = input.value?.getNativeElement();
  if (
    element instanceof HTMLInputElement &&
    (request.value.kind === 'input' || request.value.valueSelection)
  ) {
    const [start, end] = request.value.valueSelection ?? [0, request.value.value.length];
    element.setSelectionRange(start, end);
  }
});
watch(
  () => request.value?.active,
  async (index) => {
    await nextTick();
    if (index !== undefined) itemElements.get(index)?.scrollIntoView({ block: 'nearest' });
  },
);
function keydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return;
  if (!['ArrowUp', 'ArrowDown', 'Enter', 'Escape'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === 'Escape') request.value?.cancel();
  else if (event.key === 'Enter') void request.value?.accept();
  else moveQuickInput(event.key === 'ArrowUp' ? -1 : 1);
}
</script>
<style scoped>
.quick-input {
  width: 680px;
  max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 24px);
  margin-top: 28px;
  display: flex;
  flex-direction: column;
  overflow: hidden !important;
  border: 1px solid var(--vscode-border);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.36);
  touch-action: manipulation;
}
.quick-input-header {
  flex: 0 0 auto;
}
.quick-items {
  flex: 1 1 auto;
  min-height: 0;
  max-height: min(62dvh, 520px);
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  touch-action: pan-y;
  border-top: 1px solid var(--vscode-border);
}
.quick-item {
  min-height: 44px;
  touch-action: pan-y;
  user-select: none;
  -webkit-tap-highlight-color: rgba(77, 171, 247, 0.2);
}
.quick-footer {
  flex: 0 0 auto;
  border-top: 1px solid var(--vscode-border);
}
.quick-items :deep(.q-item--active) {
  background: var(--vscode-list-activeSelectionBackground);
  color: var(--vscode-list-activeSelectionForeground);
}
.quick-items :deep(.q-item__label--caption) {
  color: var(--vscode-muted);
}
@media (max-width: 768px) {
  .quick-input {
    margin-top: 8px;
    max-height: calc(100dvh - 16px);
  }
}
</style>
