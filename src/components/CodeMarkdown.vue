<template>
  <!-- The renderer sanitizes MarkdownString HTML before it enters this element. -->
  <div class="code-markdown" @click="follow" v-html="html" />
</template>
<script setup lang="ts">
import { ref, watchEffect, onScopeDispose } from 'vue';
import '@vscode/codicons/dist/codicon.css';
import { Notify, openURL } from 'quasar';
import { commands, Uri, workspace, window as codeWindow } from 'src/services/codeApi';
import {
  renderCodeMarkdown,
  openCodeMarkdownLink,
  type CodeMarkdown,
  type CodeMarkdownLinkHost,
} from 'src/services/codeMarkdown';
import {
  maskCodeMarkdownImages,
  prepareCodeMarkdownImages,
} from 'src/services/codeMarkdownResources';
import { useWorkspaceStore } from 'src/stores/workspace';
const props = defineProps<{ content: CodeMarkdown; linkHost?: CodeMarkdownLinkHost | undefined }>();
const html = ref('');
const store = useWorkspaceStore();
const resourceRevision = ref(0);
const changed = () => {
  resourceRevision.value++;
};
globalThis.window?.addEventListener('workspace-files-changed', changed);
onScopeDispose(() => globalThis.window?.removeEventListener('workspace-files-changed', changed));
watchEffect((onCleanup) => {
  const content = props.content;
  // Re-read after project changes, including replacement of an image on disk.
  void store.state.rootEntry;
  void store.state.workspaceId;
  void resourceRevision.value;
  let live = true;
  onCleanup(() => {
    live = false;
  });
  html.value = renderCodeMarkdown(
    typeof content === 'string' ? content : maskCodeMarkdownImages(content),
  );
  if (typeof content !== 'string')
    void prepareCodeMarkdownImages(content, () => live).then((prepared) => {
      if (live) html.value = renderCodeMarkdown(prepared);
    });
});
async function follow(event: MouseEvent) {
  const link = (event.target as Element | null)?.closest('a');
  if (!link) return;
  event.preventDefault();
  event.stopPropagation();
  try {
    await openCodeMarkdownLink(
      link.getAttribute('data-code-href') ?? link.getAttribute('href') ?? '',
      props.content,
      props.linkHost ?? {
        executeCommand: (id, ...args) => commands.executeCommand(id, ...args),
        async openUri(uri) {
          if (/^(?:https?:|mailto:)/i.test(uri)) {
            openURL(uri);
            return;
          }
          await codeWindow.showTextDocument(await workspace.openTextDocument(Uri.parse(uri)));
        },
      },
    );
  } catch (error) {
    Notify.create({ type: 'negative', message: String(error) });
  }
}
</script>
<style scoped>
.code-markdown {
  overflow-wrap: anywhere;
  line-height: 1.5;
  white-space: normal;
}
.code-markdown :deep(a) {
  color: var(--vscode-textLink-foreground, #4dabf7);
}
.code-markdown :deep(p:first-child) {
  margin-top: 0;
}
.code-markdown :deep(p:last-child) {
  margin-bottom: 0;
}
.code-markdown :deep(p) {
  margin-bottom: 0.65em;
}
.code-markdown :deep(img) {
  max-width: 100%;
  vertical-align: middle;
}
.code-markdown :deep(pre) {
  overflow: auto;
}
.code-markdown :deep(ul),
.code-markdown :deep(ol) {
  padding-left: 1.5em;
}
.code-markdown :deep(table) {
  border-collapse: collapse;
}
.code-markdown :deep(td),
.code-markdown :deep(th) {
  padding: 0.25em;
  border: 1px solid currentColor;
}
</style>
