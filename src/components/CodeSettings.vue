<template>
  <div class="code-settings q-pa-md">
    <p>可按工作区或当前设备分别配置编辑器与扩展设置。</p>
    <q-input v-model="query" dense outlined label="搜索设置" clearable />
    <q-select
      v-model="key"
      :options="options"
      label="设置项"
      emit-value
      map-options
      class="q-mt-sm"
    />
    <template v-if="schema">
      <p class="q-mt-md">{{ schema.description || schema.markdownDescription || key }}</p>
      <q-select v-model="target" :options="targets" label="保存位置" emit-value map-options />
      <q-select
        v-model="language"
        :options="languages"
        label="适用语言"
        emit-value
        map-options
        :disable="schema.scope !== 'language-overridable'"
      />
      <q-toggle v-if="schema.type === 'boolean'" v-model="booleanValue" :label="key" />
      <q-select
        v-else-if="schema.enum"
        v-model="text"
        :options="schema.enum.map((v) => String(v))"
        label="值"
      />
      <q-input
        v-else
        v-model="text"
        :type="complex ? 'textarea' : 'text'"
        :label="complex ? '值（JSON）' : '值'"
        autogrow
      />
      <p class="text-caption">
        默认值：{{ JSON.stringify(defaultValue) }} ·
        {{ overridden ? '此范围有覆盖值' : '此范围使用继承值' }}
      </p>
      <div class="row q-gutter-sm">
        <q-btn label="保存" color="primary" :loading="busy" @click="save(false)" />
        <q-btn label="恢复继承值" flat :disable="busy || !overridden" @click="save(true)" />
      </div>
    </template>
    <p v-if="message" role="status" class="q-mt-md">{{ message }}</p>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { ConfigurationTarget, mergeConfiguration } from '@anh/compat-core/configuration-model';
import { codeConfiguration } from 'src/services/codeConfiguration';
import { codeConfigurationRegistry } from 'src/services/codeConfigurationRegistry';
import { useProjectStore } from 'src/stores/project';
const props = withDefaults(defineProps<{ initialQuery?: string }>(), { initialQuery: '' });
const project = useProjectStore();
const query = ref(props.initialQuery),
  key = ref('editor.wordWrap');
const target = ref(project.state.root ? ConfigurationTarget.Workspace : ConfigurationTarget.Global),
  language = ref('');
const text = ref(''),
  booleanValue = ref(false),
  busy = ref(false),
  message = ref(''),
  revision = ref(0);
const targets = [
  { label: '工作区', value: ConfigurationTarget.Workspace },
  { label: '用户（当前设备）', value: ConfigurationTarget.Global },
];
const languages = [
  { label: '全部语言', value: '' },
  { label: 'Markdown', value: 'markdown' },
  { label: '纯文本', value: 'plaintext' },
];
const registry = computed(() => {
  void revision.value;
  return codeConfigurationRegistry.properties;
});
const options = computed(() =>
  Object.entries(registry.value)
    .filter(([key]) => codeConfigurationRegistry.matchesQuery(key, query.value ?? ''))
    .map(([value, schema]) => ({
      value,
      label: typeof schema.anhName === 'string' ? schema.anhName : value,
    })),
);
const schema = computed(() => registry.value[key.value]);
const complex = computed(
  () =>
    schema.value?.type === 'object' ||
    schema.value?.type === 'array' ||
    Array.isArray(schema.value?.type),
);
const config = () =>
  codeConfiguration.getConfiguration(undefined, {
    root: project.state.root,
    languageId: language.value,
  });
const defaultValue = computed(() => {
  void revision.value;
  const inspected = config().inspect(key.value);
  return language.value
    ? mergeConfiguration(inspected?.defaultValue, inspected?.defaultLanguageValue)
    : inspected?.defaultValue;
});
const overridden = computed(() => {
  void revision.value;
  const inspected = config().inspect(key.value);
  return (
    (target.value === ConfigurationTarget.Global
      ? language.value
        ? inspected?.globalLanguageValue
        : inspected?.globalValue
      : language.value
        ? inspected?.workspaceLanguageValue
        : inspected?.workspaceValue) !== undefined
  );
});
function reload() {
  const value = config().get(key.value);
  booleanValue.value = value === true;
  text.value =
    typeof value === 'string' && !complex.value ? value : (JSON.stringify(value, null, 2) ?? '');
}
const subscription = codeConfiguration.onDidChangeConfiguration(() => {
  revision.value++;
  reload();
});
onBeforeUnmount(() => subscription.dispose());
watch(
  options,
  (items) => {
    if (!items.some((item) => item.value === key.value)) key.value = items[0]?.value ?? '';
  },
  { immediate: true },
);
watch(
  [key, target, language, () => project.state.root],
  () => {
    if (!project.state.root && target.value === ConfigurationTarget.Workspace)
      target.value = ConfigurationTarget.Global;
    if (schema.value?.scope !== 'language-overridable') language.value = '';
    reload();
    void codeConfiguration.load(project.state.root).catch((error) => {
      message.value = String(error);
    });
  },
  { immediate: true },
);
async function save(reset: boolean) {
  if (!schema.value) {
    message.value = '此设置已移除';
    return;
  }
  busy.value = true;
  message.value = '';
  try {
    let value: unknown = undefined;
    if (!reset) {
      value =
        schema.value?.type === 'boolean'
          ? booleanValue.value
          : schema.value?.enum
            ? schema.value.enum.find((v) => String(v) === text.value)
            : complex.value
              ? JSON.parse(text.value)
              : schema.value?.type === 'number' || schema.value?.type === 'integer'
                ? Number(text.value)
                : text.value;
      if (schema.value?.type === 'array' && !Array.isArray(value))
        throw new Error('请输入 JSON 数组');
      if (
        schema.value?.type === 'object' &&
        (!value || typeof value !== 'object' || Array.isArray(value))
      )
        throw new Error('请输入 JSON 对象');
      if (
        typeof value === 'number' &&
        (!text.value.trim() ||
          !Number.isFinite(value) ||
          (schema.value?.type === 'integer' && !Number.isInteger(value)) ||
          value < (schema.value?.minimum ?? -Infinity) ||
          value > (schema.value?.maximum ?? Infinity))
      )
        throw new Error('数值超出允许范围');
    }
    await config().update(key.value, value, target.value, !!language.value);
    reload();
    message.value = '已保存';
  } catch (error) {
    message.value = String(error);
  } finally {
    busy.value = false;
  }
}
</script>
<style scoped>
.code-settings {
  overflow: auto;
  min-width: 0;
}
.code-settings p {
  overflow-wrap: anywhere;
}
</style>
