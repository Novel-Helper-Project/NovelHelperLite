<template>
  <section class="code-webview">
    <iframe v-if="source" ref="frame" :key="generation" :srcdoc="source" :title="title"
      :sandbox="panel?.webview.options.enableScripts ? 'allow-scripts' : ''" />
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>
<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
import type { CodeWebviewContent } from 'src/services/codeWebviews';

import { prepareWebviewHtml, prepareWebviewMessage } from 'src/services/codeWebviewHtml';
import { readCodeWebviewTheme } from 'src/services/codeWebviewTheme';
const props = withDefaults(defineProps<{ owner?: CodeWebviewContent | undefined; title: string; visible?: boolean }>(), { visible: true });
const emit = defineEmits<{ rendered: [] }>();
defineExpose({ focus() { if (!frame.value) return false; frame.value.focus(); return true; } });
const panel = computed(() => props.owner);
const frame = ref<HTMLIFrameElement>(), source = ref(''), error = ref(''), generation = ref(0);
let requestId = 0;
let token = '', alive = true, detach: (() => void) | undefined;
let lastRevision: number | undefined;
let lastOwner: string | undefined;
let lastThemeSignature = '';
let themeObserver: MutationObserver | undefined;
function updateTheme(force = false) {
  if (!alive || !panel.value?.current()) return;
  const nextTheme = readCodeWebviewTheme();
  const signature = JSON.stringify(nextTheme);
  if (!force && signature === lastThemeSignature) return;
  lastThemeSignature = signature;
  if (panel.value.webview.options.enableScripts) {
    frame.value?.contentWindow?.postMessage({ anhWebview: token, kind: 'theme', value: nextTheme }, '*');
  } else { void render(); }
}
function connect() {
  detach?.();
  const owner = panel.value, secret = token;
  let messages = Promise.resolve();
  detach = owner?.attach(value => {
    messages = messages.then(async () => {
      const data = await prepareWebviewMessage(owner, value);
      if (alive && secret === token && owner.current())
        frame.value?.contentWindow?.postMessage({ anhWebview: secret, value: data }, '*');
    }).catch(reason => { if (alive && secret === token) error.value = String(reason); });
  });
}
async function render() {
  const current = panel.value, request = ++requestId;
  if (!current?.current()) { source.value = ''; return; }
  const nextToken = crypto.randomUUID();
  try {
    const html = await prepareWebviewHtml(current, nextToken);
    if (alive && request === requestId && current.current()) {
      token = nextToken; connect(); source.value = html; generation.value++; error.value = '';
      await nextTick(); if (alive && request === requestId) emit('rendered');
    }
  } catch (reason) { if (alive && request === requestId) error.value = String(reason); }
}
function receive(event: MessageEvent) {
  if (event.source !== frame.value?.contentWindow || !event.data || event.data.anhWebview !== token) return;
  panel.value?.receive(event.data);
  if (event.data.kind === 'ready') updateTheme(true);
}
watch(() => [panel.value?.id, panel.value?.render.revision, props.visible], () => {
  if (lastOwner !== panel.value?.id) {
    requestId++; source.value = ''; detach?.(); lastRevision = undefined; lastOwner = panel.value?.id; lastThemeSignature = '';
  }
  if (props.visible || panel.value?.retainContextWhenHidden) {
    if (!source.value || panel.value?.render.revision !== lastRevision) {
      lastRevision = panel.value?.render.revision; void render();
    }
  } else { requestId++; source.value = ''; detach?.(); }
}, { immediate: true });
onMounted(() => {
  window.addEventListener('message', receive);
  themeObserver = new MutationObserver(() => updateTheme(false));
  for (const element of [document.documentElement, document.body]) themeObserver.observe(element, { attributes: true, attributeFilter: ['class', 'style', 'data-anh-color-theme'] });
});
onBeforeUnmount(() => { alive = false; requestId++; detach?.(); themeObserver?.disconnect(); window.removeEventListener('message', receive); });
</script>
<style scoped>
.code-webview { flex: 1; width: 100%; height: 100%; min-height: 0; position: relative; background: var(--vscode-editor-background, #0f1216); }
iframe { display: block; width: 100%; height: 100%; border: 0; background: var(--vscode-editor-background, #0f1216); }
p { position: absolute; inset: 0; padding: 12px; overflow: auto; }
</style>
