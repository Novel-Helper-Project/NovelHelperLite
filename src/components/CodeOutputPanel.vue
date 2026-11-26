<template>
  <section v-if="outputVisible" class="code-output" aria-label="输出">
    <div class="output-toolbar">
      <label for="code-output-channel">输出</label>
      <select id="code-output-channel" v-model="activeOutputChannel" aria-label="输出通道">
        <option v-for="channel in outputChannels" :key="channel.id" :value="channel">{{ channel.name }}</option>
      </select>
      <q-btn flat dense round icon="delete_sweep" title="清空输出" aria-label="清空输出" @click="activeOutputChannel?.clear()" />
      <q-btn flat dense round icon="close" title="关闭输出" aria-label="关闭输出" @click="outputVisible = false" />
    </div>
    <pre ref="content" tabindex="0" aria-label="输出内容">{{ activeOutputChannel?.text || '暂无输出' }}</pre>
  </section>
</template>
<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { outputChannels, activeOutputChannel, outputVisible, outputFocusRequest } from 'src/services/codeOutputChannels';
const content = ref<HTMLElement>();
watch(outputFocusRequest, async () => { await nextTick(); content.value?.focus(); });
watch(() => activeOutputChannel.value?.text, async () => {
  const element = content.value;
  const atEnd = !element || element.scrollHeight - element.scrollTop - element.clientHeight < 32;
  await nextTick();
  if (atEnd && content.value) content.value.scrollTop = content.value.scrollHeight;
});
</script>
<style scoped>
.code-output { flex: 0 0 auto; height: min(30vh, 260px); min-height: 110px; background: var(--vscode-panel-background, #161a20); color: var(--vscode-text, #dfe3ea); border-top: 1px solid var(--vscode-panel-border, #2c333d); display: flex; flex-direction: column; min-width: 0; }
.output-toolbar { display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-bottom: 1px solid var(--vscode-border); font-size: 12px; }
select { flex: 1; min-width: 0; max-width: 360px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border); border-radius: 3px; padding: 3px 6px; font-size: 12px; }
pre { flex: 1; min-height: 0; margin: 0; padding: 8px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
</style>
