<template>
  <section class="anh-role-editor">
    <div class="row items-center q-gutter-sm q-pa-sm">
      <q-input v-model="search" dense outlined clearable class="col" placeholder="搜索角色" />
      <q-btn flat dense icon="code" label="源文件" @click="source" />
      <q-btn flat dense icon="save" label="保存" @click="save" />
      <q-btn flat dense icon="add" label="角色" @click="add" />
    </div>
    <q-banner v-if="error" class="bg-red-1 text-negative q-ma-sm"
      >{{ error }}
      <template #action><q-btn flat label="重新读取" @click="reload" /></template>
    </q-banner>
    <q-expansion-item
      v-if="session"
      dense
      icon="casino"
      label="随机生成角色"
      class="anh-role-editor__generator"
      @before-show="loadGenerator"
    >
      <RandomRoleGenerator
        :cultures="cultures"
        :candidates="generatedCandidates"
        :loading-options="loadingGenerator"
        :generating="generating"
        :error="generatorError"
        @request-options="loadGenerator"
        @generate="generateRoles"
        @add-role="addGeneratedRole"
      />
    </q-expansion-item>
    <div v-if="session" class="anh-role-editor__body">
      <nav class="anh-role-editor__list">
        <q-list dense>
          <q-item
            v-for="card in filtered"
            :key="card.id"
            clickable
            :active="card.id === selected"
            @click="selected = card.id"
          >
            <q-item-section
              >{{ card.base.name
              }}<q-item-label caption>{{ card.base.type }}</q-item-label></q-item-section
            >
          </q-item>
        </q-list>
      </nav>
      <div class="anh-role-editor__card">
        <template v-if="active">
          <RoleCardTable
            :key="active.id"
            :model-value="active"
            @update:model-value="update"
            @request-lookup-candidates="generateLookupKeys"
          />
          <q-btn
            flat
            dense
            color="negative"
            class="q-ma-sm"
            icon="delete"
            label="删除此角色"
            @click="remove"
          />
        </template>
        <p v-else class="q-pa-md">
          选择或创建角色。修改会保留在当前文档中，可切换到源文件继续编辑。
        </p>
      </div>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { Dialog } from 'quasar';
import RoleCardTable from '../../../andrea-novel-helper/packages/webview/src/components/RoleCardTable.vue';
import RandomRoleGenerator from '../../../andrea-novel-helper/packages/webview/src/components/RandomRoleGenerator.vue';
import type { RoleCardDocument } from '@anh/compat-core/role-card-document';
import type { RoleCardModel, RoleCardModelWithId } from '@anh/compat-core/role-card-model';
import type { CultureConfig } from '@anh/compat-core/name-generator';
import type { LookupKeyGenerationKind } from '@anh/compat-core/role-lookup-generation';
import type { OpenFile } from 'src/stores/workspace';
import { commands, Uri } from 'src/services/codeApi';
import {
  createAnhRoleCardEditor,
  onAnhRoleCardReveal,
  takeAnhRoleCardReveal,
} from './roleCardEditor';
import { editorInstanceId } from 'src/services/editorTabIdentity';
const props = defineProps<{ file: OpenFile }>();
const session = shallowRef<RoleCardDocument>();
const selected = ref(''),
  search = ref(''),
  error = ref('');
let editor: ReturnType<typeof createAnhRoleCardEditor> | undefined;
const cultures = ref<CultureConfig[]>([]),
  generatedCandidates = ref<RoleCardModelWithId[]>([]);
const loadingGenerator = ref(false),
  generating = ref(false),
  generatorError = ref('');
let generatedBatch:
  | Awaited<ReturnType<ReturnType<typeof createAnhRoleCardEditor>['generateRoles']>>
  | undefined;
let generationRequest = 0;
async function loadGenerator() {
  const current = editor;
  loadingGenerator.value = true;
  try {
    const { nameGenerator } = await import('./nameGenerator');
    if (current !== editor || !current) return;
    cultures.value = nameGenerator.getSupportedCultures();
    generatorError.value = '';
  } catch (reason) {
    if (current === editor) generatorError.value = String(reason);
  } finally {
    if (current === editor) loadingGenerator.value = false;
  }
}
async function generateRoles(options: unknown) {
  const current = editor,
    request = ++generationRequest;
  if (!current) return;
  generatedBatch = undefined;
  generatedCandidates.value = [];
  generating.value = true;
  generatorError.value = '';
  try {
    const batch = await current.generateRoles(options);
    if (current !== editor || request !== generationRequest) return;
    generatedBatch = batch;
    generatedCandidates.value = batch.candidates;
  } catch (reason) {
    if (current === editor && request === generationRequest) generatorError.value = String(reason);
  } finally {
    if (current === editor && request === generationRequest) generating.value = false;
  }
}
function addGeneratedRole(candidate: RoleCardModelWithId) {
  try {
    if (!generatedBatch) return;
    session.value = generatedBatch.add(candidate.id);
    selected.value = candidate.id;
    generatedCandidates.value = generatedCandidates.value.filter(
      (card) => card.id !== candidate.id,
    );
    generatorError.value = '';
  } catch (reason) {
    generatorError.value = String(reason);
  }
}
const cards = computed(() => session.value?.cards ?? []);
const filtered = computed(() =>
  cards.value.filter((card) => card.base.name.includes(search.value ?? '')),
);
const active = computed(() => cards.value.find((card) => card.id === selected.value));
function reveal() {
  const name = takeAnhRoleCardReveal(props.file);
  if (name)
    selected.value = cards.value.find((card) => card.base.name === name)?.id ?? selected.value;
}
const revealListener = onAnhRoleCardReveal((instance) => {
  if (instance === editorInstanceId(props.file)) reveal();
});
function reload() {
  try {
    if (!editor) editor = createAnhRoleCardEditor(props.file);
    session.value = editor.reload();
    selected.value = cards.value[0]?.id ?? '';
    reveal();
    error.value = '';
  } catch (reason) {
    session.value = undefined;
    error.value = String(reason);
  }
}
watch(
  () => props.file.content,
  (text) => {
    if (text === session.value?.text) return;
    // An async command can publish its document edit before this component resumes.
    // Adopt that same session so the source echo cannot replace its structural IDs.
    const published = editor?.session;
    if (text === published?.text) session.value = published;
    else reload();
  },
  { immediate: true },
);
function commit(next: RoleCardDocument['cards']) {
  try {
    session.value = editor!.update(next);
    error.value = '';
  } catch (reason) {
    error.value = String(reason);
  }
}
function update(value: RoleCardModel & { id?: string }) {
  if (value.id !== selected.value) return;
  commit(
    cards.value.map((card) => (card.id === selected.value ? { ...value, id: card.id } : card)),
  );
}
async function generateLookupKeys(payload: {
  kind: LookupKeyGenerationKind;
  snapshot: RoleCardModel & { id?: string };
}) {
  const current = editor,
    id = payload.snapshot.id;
  if (!current || !id || id !== selected.value) return;
  try {
    const next = await current.generateLookupKeys(id, payload.kind);
    if (current !== editor) return;
    session.value = next;
    error.value = '';
  } catch (reason) {
    if (current === editor) error.value = String(reason);
  }
}
function add() {
  const current = editor,
    baseline = session.value;
  Dialog.create({
    title: '创建角色',
    prompt: { model: '', type: 'text', isValid: (value) => !!value.trim() },
    cancel: true,
  }).onOk((name: string) => {
    if (!current || current !== editor || baseline !== session.value) {
      error.value = '角色文档已变化，请重新创建';
      return;
    }
    const id = `new_${crypto.randomUUID()}`;
    commit([...cards.value, { id, base: { name: name.trim(), type: '角色' } }]);
    if (cards.value.some((card) => card.id === id)) selected.value = id;
  });
}
function remove() {
  const current = active.value,
    baseline = session.value;
  if (!current) return;
  Dialog.create({
    title: '删除角色',
    message: `删除「${current.base.name}」？`,
    cancel: true,
  }).onOk(() => {
    if (baseline !== session.value) {
      error.value = '角色文档已变化，请重新删除';
      return;
    }
    commit(cards.value.filter((card) => card.id !== current.id));
    if (!cards.value.some((card) => card.id === current.id))
      selected.value = cards.value[0]?.id ?? '';
  });
}
async function source() {
  await commands.executeCommand('vscode.openWith', Uri.file(props.file.path), 'default');
}
async function save() {
  try {
    if (!(await editor?.save())) throw new Error('保存未完成');
  } catch (reason) {
    error.value = String(reason);
  }
}
onBeforeUnmount(() => {
  revealListener.dispose();
  editor?.dispose();
  editor = undefined;
});
</script>
<style scoped>
.anh-role-editor {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.anh-role-editor__body {
  display: flex;
  flex: 1;
  min-height: 0;
}
.anh-role-editor__generator {
  flex-shrink: 0;
  max-height: 48%;
  overflow: auto;
}
.anh-role-editor__list {
  width: 160px;
  flex-shrink: 0;
  overflow: auto;
  border-right: 1px solid #8884;
}
.anh-role-editor__card {
  flex: 1;
  min-width: 0;
  overflow: auto;
  padding: 8px;
}
@media (max-width: 600px) {
  .anh-role-editor__body {
    flex-direction: column;
  }
  .anh-role-editor__list {
    width: 100%;
    max-height: 130px;
    border-bottom: 1px solid #8884;
  }
}
</style>
