<template>
  <q-dialog v-model="visible" :maximized="$q.screen.lt.sm" persistent>
    <q-card class="quick-note">
      <q-card-section class="row items-center">
        <div class="text-h6 col">随手记</div>
        <q-btn
          flat
          round
          icon="close"
          aria-label="收起，保留草稿"
          :disable="saving"
          @click="visible = false"
        />
      </q-card-section>
      <q-card-section class="note-fields">
        <div class="text-caption">
          {{ workspace.state.rootEntry?.name }}
        </div>
        <q-input v-model="title" outlined label="标题（可留空）" maxlength="80" :disable="saving" />
        <div class="row q-gutter-xs">
          <q-btn
            v-for="item in NOTE_TEMPLATES"
            :key="item.id"
            dense
            flat
            :label="item.label"
            :disable="saving"
            @click="insertTemplate(item.body)"
          />
        </div>
        <q-input
          v-model="body"
          outlined
          type="textarea"
          label="输入便签内容…"
          autofocus
          :disable="saving"
          :input-style="{ minHeight: '220px' }"
          @keydown.ctrl.enter.prevent="save"
          @keydown.meta.enter.prevent="save"
        />
        <div role="status" class="text-caption">
          {{
            draftError || identityError || '草稿会自动暂存，点击保存后写入工作区。'
          }}
        </div>
        <div v-if="error" class="text-negative" role="alert">{{ error }}</div>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn flat label="收起" :disable="saving" @click="visible = false" />
        <q-btn
          color="primary"
          label="保存便签"
          icon="save"
          :loading="saving"
          :disable="!title.trim() && !body.trim()"
          @click="save"
        />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue';
import { useQuasar } from 'quasar';
import { useWorkspaceStore } from 'src/stores/workspace';
import { captureNote, NOTE_TEMPLATES } from 'src/services/quickNotes';
import { useNoteWorkspaceKey } from 'src/composables/useNoteWorkspaceKey';

const $q = useQuasar();
const workspace = useWorkspaceStore();
const visible = ref(false);
const title = ref('');
const body = ref('');
const saving = ref(false);
const error = ref('');
const draftError = ref('');
const { key: workspaceKey, error: identityError } = useNoteWorkspaceKey(
  computed(() => workspace.state.rootEntry),
);
const scope = computed(() => (workspaceKey.value ? `quick-note-draft:${workspaceKey.value}` : ''));
let activeDraftKey = '';
let restoring = false;

function persistDraft() {
  if (!activeDraftKey || restoring) return;
  try {
    localStorage.setItem(activeDraftKey, JSON.stringify({ title: title.value, body: body.value }));
    draftError.value = '';
  } catch {
    draftError.value = '本设备草稿存储不可用，请及时保存到工作区。';
  }
}

watch(
  scope,
  (key) => {
    persistDraft();
    visible.value = false;
    restoring = true;
    activeDraftKey = key;
    title.value = '';
    body.value = '';
    error.value = '';
    draftError.value = '';
    try {
      const stored = JSON.parse(localStorage.getItem(key) || '{}') as Record<string, unknown>;
      title.value = typeof stored.title === 'string' ? stored.title : '';
      body.value = typeof stored.body === 'string' ? stored.body : '';
    } catch {
      draftError.value = '无法读取本设备草稿';
    }
    restoring = false;
  },
  { immediate: true, flush: 'sync' },
);
watch([title, body], persistDraft, { flush: 'sync' });

function insertTemplate(template: string) {
  if (!template) return;
  body.value += `${body.value ? '\n\n' : ''}${template}`;
}
function open() {
  if (!workspace.state.rootEntry) {
    $q.notify('请先打开工作区');
    return;
  }
  if (!activeDraftKey) {
    $q.notify('正在读取工作区草稿，请稍后重试');
    return;
  }
  error.value = '';
  visible.value = true;
}
async function save() {
  const root = workspace.state.rootEntry;
  if (!root || saving.value) return;
  const key = activeDraftKey;
  saving.value = true;
  error.value = '';
  try {
    await captureNote(root, title.value, body.value);
    if (key === activeDraftKey) {
      title.value = '';
      body.value = '';
      visible.value = false;
    } else {
      try {
        localStorage.removeItem(key);
      } catch {
        /* Saved Markdown remains authoritative. */
      }
    }
    window.dispatchEvent(new CustomEvent('workspace-files-changed'));
    $q.notify({ type: 'positive', message: `便签已保存到 ${root.name}` });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    if (key === activeDraftKey) error.value = message;
    $q.notify({ type: 'negative', message });
  } finally {
    saving.value = false;
  }
}
function shortcut(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'j') {
    event.preventDefault();
    open();
  }
}
onMounted(() => {
  window.addEventListener('quick-note', open);
  window.addEventListener('keydown', shortcut);
});
onBeforeUnmount(() => {
  persistDraft();
  window.removeEventListener('quick-note', open);
  window.removeEventListener('keydown', shortcut);
});
</script>

<style scoped>
.quick-note {
  width: 620px;
  max-width: 100vw;
  display: flex;
  flex-direction: column;
}
.note-fields {
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-y: auto;
  flex: 1;
}
</style>
