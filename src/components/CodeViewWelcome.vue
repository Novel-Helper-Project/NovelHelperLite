<template>
  <div class="view-welcome">
    <section v-for="entry in entries" :key="entry.id">
      <template v-for="(block, index) in entry.blocks" :key="index">
        <button v-if="block.kind === 'button'" type="button" class="welcome-button"
          :disabled="!enabled(entry.id, block.href, block.markdown)" :title="block.tooltip || block.label"
          @click="follow(entry.id, block.href, block.markdown)">
          <CodeTextWithIcons :text="block.label" />
        </button>
        <CodeMarkdown v-else :content="block.markdown" :link-host="host(entry.id)" />
      </template>
    </section>
  </div>
</template>
<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue';
import { Notify, openURL } from 'quasar';
import { commands, Uri, workspace, window as codeWindow } from 'src/services/codeApi';
import { resolveCodeViewWelcome, isCodeViewWelcomeCommandEnabled } from 'src/services/codeMenus';
import { codeViewWelcomeBlocks, codeViewWelcomeCommand } from 'src/services/codeViewWelcome';
import { openCodeMarkdownLink, resolveCodeMarkdownLink, type CodeMarkdown as CodeMarkdownContent, type CodeMarkdownLinkHost } from 'src/services/codeMarkdown';
import CodeMarkdown from './CodeMarkdown.vue';
import CodeTextWithIcons from './CodeTextWithIcons.vue';
const props = defineProps<{ viewId: string }>();
let alive = true;
onBeforeUnmount(() => { alive = false; });
const entries = computed(() => resolveCodeViewWelcome(props.viewId).map(entry => ({ ...entry, blocks: codeViewWelcomeBlocks(entry.contents) })));
function current(id: string) { return resolveCodeViewWelcome(props.viewId).find(entry => entry.id === id); }
function enabled(id: string, href: string, content: CodeMarkdownContent) {
  if (!current(id)?.enabled) return false;
  const command = codeViewWelcomeCommand(href);
  return command ? isCodeViewWelcomeCommandEnabled(command, props.viewId) : !!resolveCodeMarkdownLink(href, content) && !/^command:/i.test(href);
}
function host(id: string): CodeMarkdownLinkHost {
  // Capture the view: old links cannot act on a newly selected tree.
  const viewId = props.viewId;
  const check = () => {
    if (!alive || props.viewId !== viewId || !current(id)?.enabled) throw new Error('此视图引导已失效');
  };
  return {
    async executeCommand(command, ...args) {
      check();
      if (!isCodeViewWelcomeCommandEnabled(command, viewId)) throw new Error(`命令当前不可用：${command}`);
      return commands.executeCommand(command, ...args);
    },
    async openUri(uri) {
      check();
      if (/^(?:https?:|mailto:)/i.test(uri)) { openURL(uri); return; }
      await codeWindow.showTextDocument(await workspace.openTextDocument(Uri.parse(uri)));
    },
  };
}
async function follow(id: string, href: string, content: CodeMarkdownContent) {
  if (!enabled(id, href, content)) return;
  try { await openCodeMarkdownLink(href, content, host(id)); }
  catch (error) { Notify.create({ type: 'negative', message: String(error) }); }
}
</script>
<style scoped>
.view-welcome { padding: 8px; }
.view-welcome section + section { margin-top: 12px; }
.welcome-button { display: block; width: 100%; margin: 8px 0; padding: 6px 10px; border: 0; border-radius: 2px; cursor: pointer; color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
.welcome-button:disabled { opacity: .5; cursor: default; }
.welcome-button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: 2px; }
</style>
