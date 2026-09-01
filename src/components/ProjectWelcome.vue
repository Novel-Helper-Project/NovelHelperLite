<template>
  <div class="project-home">
    <div class="home-toolbar">
      <div class="home-title">
        <span class="material-icons">menu_book</span>
        <span>{{ projectTitle }}</span>
      </div>
      <q-btn v-if="project.state.root" dense flat round icon="refresh" title="刷新项目状态"
        :loading="project.state.loading" @click="project.refresh" />
    </div>

    <div v-if="!project.state.root" class="empty-workspace">
      <span class="material-icons empty-icon">folder_open</span>
      <div class="empty-title">打开写作工作区</div>
      <q-btn color="primary" icon="folder_open" label="打开文件夹" @click="openWorkspace" />
    </div>

    <div v-else-if="project.state.loading && !status" class="loading-state">
      <q-spinner size="30px" color="primary" />
      <span>正在检查项目</span>
    </div>

    <div v-else class="project-content">
      <div class="project-summary">
        <div>
          <div class="project-name">{{ status?.project?.name || project.state.root.name }}</div>
          <div class="project-meta">
            <span>{{ status?.project?.author || '未初始化' }}</span>
            <span v-if="status?.project?.tags.length">{{ status.project.tags.join(' / ') }}</span>
          </div>
        </div>
        <q-badge :color="status?.initialized ? 'positive' : 'warning'">
          {{ status?.initialized ? 'Code 工程就绪' : '需要初始化' }}
        </q-badge>
      </div>

      <q-banner v-if="project.state.error" dense class="status-banner error-banner">
        {{ project.state.error }}
      </q-banner>
      <q-banner v-else-if="status?.parseError" dense class="status-banner error-banner">
        project-config.json5：{{ status.parseError }}
      </q-banner>
      <q-banner v-else-if="!status?.initialized" dense class="status-banner warning-banner">
        缺少：{{ missingLabel }}
        <template #action>
          <q-btn flat color="warning" icon="construction" label="初始化" @click="openWizard" />
        </template>
      </q-banner>

      <div class="action-grid">
        <button class="home-action" type="button" @click="openProjectFile('anhproject.md')">
          <span class="material-icons">badge</span><span>项目信息</span>
        </button>
        <button class="home-action" type="button" @click="openProjectFile('project-config.json5')">
          <span class="material-icons">tune</span><span>项目配置</span>
        </button>
        <button class="home-action" type="button" @click="openProjectFile(roleFileTarget)">
          <span class="material-icons">groups</span><span>角色库</span>
        </button>
        <button class="home-action" type="button" @click="openGitPanel">
          <span class="material-icons">fork_right</span><span>Git 同步</span>
        </button>
        <button class="home-action" type="button" @click="openDashboard">
          <span class="material-icons">dashboard</span><span>创作工作台</span>
        </button>
      </div>

      <div v-if="status?.project" class="project-details">
        <div class="detail-row"><span>UUID</span><code>{{ status.project.uuid }}</code></div>
        <div class="detail-row"><span>角色写入目标</span><code>{{ roleFileTarget }}</code></div>
        <div class="detail-row"><span>更新时间</span><span>{{ formatDate(status.project.updatedAt) }}</span></div>
      </div>
    </div>

    <q-dialog v-model="wizardOpen" persistent>
      <q-card class="wizard-dialog">
        <q-card-section class="wizard-header">
          <div><div class="text-h6">初始化 Code 写作工程</div><div class="text-caption">{{ project.state.root?.name }}</div></div>
          <q-btn flat round dense icon="close" title="关闭" @click="wizardOpen = false" />
        </q-card-section>
        <q-separator />
        <q-card-section class="wizard-body">
          <div class="form-grid">
            <q-input v-model="form.projectName" outlined dense label="项目名称" />
            <q-input v-model="form.projectAuthor" outlined dense label="作者" />
            <q-input v-model="form.projectDescription" outlined dense label="项目描述" class="full-field" />
            <q-input v-model="form.projectSummary" outlined dense type="textarea" autogrow label="项目简介" class="full-field" />
            <q-input v-model="form.projectTags" outlined dense label="标签" hint="使用逗号分隔" class="full-field" />
          </div>

          <q-expansion-item dense icon="settings" label="资源路径">
            <div class="form-grid advanced-fields">
              <q-input v-model="form.rolesFile" outlined dense label="角色库" />
              <q-input v-model="form.sensitiveWordsFile" outlined dense label="敏感词库" />
              <q-input v-model="form.vocabularyFile" outlined dense label="词汇库" />
              <q-input v-model="form.regexPatternsFile" outlined dense label="正则库" />
            </div>
          </q-expansion-item>

          <div class="wizard-options">
            <q-checkbox v-model="form.createStructure" label="创建默认资源" />
            <q-checkbox v-model="form.ignoreHistory" label="Git 忽略 .history" />
            <q-checkbox v-model="form.wcIgnoreVscode" label="字数统计忽略 .vscode" />
            <q-checkbox v-model="form.wcIgnoreOutOfInsights" label="字数统计忽略 .out-of-code-insights" />
            <q-toggle v-model="form.trackWritingStats" label="将 .anh-fsdb 纳入版本控制" />
          </div>
        </q-card-section>
        <q-separator />
        <q-card-actions align="right">
          <q-btn flat label="取消" @click="wizardOpen = false" />
          <q-btn color="primary" icon="check" label="执行初始化" :loading="project.state.loading"
            :disable="!form.projectName.trim()" @click="initializeProject" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useQuasar } from 'quasar';
import { useProjectStore } from 'src/stores/project';
import { useWorkspaceStore } from 'src/stores/workspace';
import { DEFAULT_LIBRARY_TARGETS, readProjectText, resolveProjectEntry } from 'src/services/projectCompatibility';

const project = useProjectStore();
const workspace = useWorkspaceStore();
const $q = useQuasar();
const wizardOpen = ref(false);
const status = computed(() => project.state.status);
const projectTitle = computed(() => status.value?.project?.name || 'Novel Helper Lite');
const roleFileTarget = computed(() => status.value?.projectJson5.rolesFile || DEFAULT_LIBRARY_TARGETS.rolesFile);
const missingLabel = computed(() => (status.value?.missing || []).map((item) => item === 'resourceFiles' ? '资源文件' : item).join('、'));

const form = reactive<{
  projectName: string;
  projectAuthor: string;
  projectDescription: string;
  projectSummary: string;
  projectTags: string;
  rolesFile: string;
  sensitiveWordsFile: string;
  vocabularyFile: string;
  regexPatternsFile: string;
  createStructure: boolean;
  ignoreHistory: boolean;
  wcIgnoreVscode: boolean;
  wcIgnoreOutOfInsights: boolean;
  trackWritingStats: boolean;
}>({
  projectName: '', projectAuthor: '', projectDescription: '这是一个小说项目', projectSummary: '项目简介', projectTags: '小说, 创作',
  rolesFile: DEFAULT_LIBRARY_TARGETS.rolesFile, sensitiveWordsFile: DEFAULT_LIBRARY_TARGETS.sensitiveWordsFile,
  vocabularyFile: DEFAULT_LIBRARY_TARGETS.vocabularyFile, regexPatternsFile: DEFAULT_LIBRARY_TARGETS.regexPatternsFile,
  createStructure: true, ignoreHistory: true, wcIgnoreVscode: true, wcIgnoreOutOfInsights: true, trackWritingStats: false,
});

function openWorkspace() { window.dispatchEvent(new CustomEvent('open-workspace-requested')); }

function openWizard() {
  const current = status.value?.project;
  form.projectName = current?.name || project.state.root?.name || '未命名项目';
  form.projectAuthor = current?.author || '作者';
  form.projectDescription = current?.description || '这是一个小说项目';
  form.projectSummary = current?.summary || '项目简介';
  form.projectTags = current?.tags.join(', ') || '小说, 创作';
  form.rolesFile = status.value?.projectJson5.rolesFile || DEFAULT_LIBRARY_TARGETS.rolesFile;
  form.sensitiveWordsFile = status.value?.projectJson5.sensitiveWordsFile || DEFAULT_LIBRARY_TARGETS.sensitiveWordsFile;
  form.vocabularyFile = status.value?.projectJson5.vocabularyFile || DEFAULT_LIBRARY_TARGETS.vocabularyFile;
  form.regexPatternsFile = status.value?.projectJson5.regexPatternsFile || DEFAULT_LIBRARY_TARGETS.regexPatternsFile;
  wizardOpen.value = true;
}

async function initializeProject() {
  try {
    const next = await project.initialize({
      projectName: form.projectName, projectAuthor: form.projectAuthor, projectDescription: form.projectDescription,
      projectSummary: form.projectSummary, projectTags: form.projectTags.split(/[,，;；、]/u), rolesFile: form.rolesFile,
      sensitiveWordsFile: form.sensitiveWordsFile, vocabularyFile: form.vocabularyFile, regexPatternsFile: form.regexPatternsFile,
      createStructure: form.createStructure, writingStatsMode: form.trackWritingStats ? 'track' : 'ignore',
      ignoreHistory: form.ignoreHistory, wcIgnoreVscode: form.wcIgnoreVscode, wcIgnoreOutOfInsights: form.wcIgnoreOutOfInsights,
    });
    wizardOpen.value = false;
    window.dispatchEvent(new CustomEvent('workspace-files-changed'));
    $q.notify({ type: next.initialized ? 'positive' : 'warning', message: next.initialized ? 'Code 工程初始化完成' : '初始化完成，但工程仍有缺失项' });
  } catch (error) {
    $q.notify({ type: 'negative', message: error instanceof Error ? error.message : String(error) });
  }
}

async function openProjectFile(relativePath: string) {
  const root = project.state.root;
  if (!root) return;
  const entry = await resolveProjectEntry(root, relativePath);
  if (!entry || entry.kind !== 'file') {
    $q.notify({ type: 'warning', message: `${relativePath} 不存在` });
    if (!status.value?.initialized) openWizard();
    return;
  }
  const content = await readProjectText(root, relativePath);
  workspace.upsertAndFocus({ path: entry.path || relativePath, name: entry.name, content: content || '',
    savedContent: content || '', fsEntry: entry, handle: entry.webHandle?.kind === 'file' ? entry.webHandle : null });
}

function openGitPanel() { window.dispatchEvent(new CustomEvent('open-sidebar-tab', { detail: 'git' })); }
function openDashboard() { window.dispatchEvent(new CustomEvent('open-dashboard')); }
function formatDate(value: Date) { return value.toLocaleString(); }
</script>

<style scoped>
.project-home { width: min(760px, calc(100% - 32px)); margin: 0 auto; padding: 24px 0; color: var(--vscode-foreground, #e8ecf3); }
.home-toolbar, .project-summary, .wizard-header { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.home-toolbar { min-height: 40px; border-bottom: 1px solid var(--vscode-border, #30343b); }
.home-title { display: flex; align-items: center; gap: 10px; font-size: 17px; font-weight: 600; }
.empty-workspace, .loading-state { min-height: 340px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; }
.empty-icon { font-size: 46px; color: #66a4d9; } .empty-title { font-size: 18px; }
.project-content { padding-top: 20px; } .project-name { font-size: 22px; font-weight: 650; }
.project-meta { display: flex; gap: 12px; margin-top: 5px; color: var(--vscode-muted, #9aa3b2); font-size: 13px; }
.status-banner { margin-top: 18px; border-left: 3px solid; } .warning-banner { border-color: #d69e2e; background: rgba(214, 158, 46, .1); }
.error-banner { border-color: #d35f68; background: rgba(211, 95, 104, .1); }
.action-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-top: 22px; }
.home-action { min-height: 76px; border: 1px solid var(--vscode-border, #30343b); border-radius: 6px; background: rgba(255,255,255,.025); color: inherit; display: flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 7px; padding: 12px; cursor: pointer; text-align: left; }
.home-action:hover { border-color: #4f8fc5; background: rgba(79,143,197,.1); } .home-action .material-icons { color: #68a7db; font-size: 22px; }
.project-details { margin-top: 22px; border-top: 1px solid var(--vscode-border, #30343b); padding-top: 12px; }
.detail-row { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 12px; padding: 7px 0; font-size: 13px; }
.detail-row > :first-child { color: var(--vscode-muted, #9aa3b2); } .detail-row code { overflow-wrap: anywhere; }
.wizard-dialog { width: min(700px, calc(100vw - 24px)); max-width: 700px; border-radius: 6px; }
.wizard-body { max-height: min(68vh, 680px); overflow-y: auto; } .form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.full-field { grid-column: 1 / -1; } .advanced-fields { padding: 12px 0; }
.wizard-options { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 12px; }
@media (max-width: 680px) { .project-home { width: calc(100% - 24px); padding-top: 14px; } .action-grid, .form-grid, .wizard-options { grid-template-columns: 1fr; } .full-field { grid-column: auto; } .detail-row { grid-template-columns: 1fr; gap: 3px; } }
</style>
