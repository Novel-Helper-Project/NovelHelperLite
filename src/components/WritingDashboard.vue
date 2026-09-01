<template>
  <div class="dashboard-workspace">
    <header class="dashboard-header">
      <div>
        <div class="dashboard-title">创作工作台</div>
        <div class="dashboard-subtitle">{{ projectName }}</div>
      </div>
      <q-btn flat round dense icon="refresh" title="刷新工作台" :loading="dashboard.state.loading" @click="reload" />
    </header>

    <div v-if="!project.state.root" class="dashboard-empty">
      <span class="material-icons">folder_open</span>
      <div>打开工作区后可读取 Code 的任务和计划</div>
      <q-btn color="primary" icon="folder_open" label="打开文件夹" @click="openWorkspace" />
    </div>

    <div v-else-if="dashboard.state.loading && !data" class="dashboard-empty">
      <q-spinner color="primary" size="30px" />
      <div>正在读取工作台</div>
    </div>

    <template v-else-if="data">
      <q-banner v-if="dashboard.state.error" dense class="dashboard-error">
        {{ dashboard.state.error }}
      </q-banner>

      <q-tabs v-model="activeSection" dense align="left" active-color="primary" indicator-color="primary" class="dashboard-tabs">
        <q-tab name="tasks" icon="checklist" label="任务" />
        <q-tab name="plan" icon="edit_note" label="日计划" />
        <q-tab name="year" icon="calendar_month" label="年计划" />
      </q-tabs>

      <q-tab-panels v-model="activeSection" class="dashboard-panels">
        <q-tab-panel name="tasks" class="dashboard-panel">
          <div class="section-toolbar">
            <div class="section-summary">{{ taskSummary }}</div>
            <q-btn color="primary" dense icon="add" label="新建任务" @click="openTaskEditor()" />
          </div>
          <div v-if="!data.tasks.length" class="section-empty">暂无任务</div>
          <div v-else class="task-list">
            <div v-for="(task, index) in data.tasks" :key="task.id" class="task-row">
              <button class="status-button" type="button" :title="statusLabels[task.status]" @click="cycleTaskStatus(index)">
                <span class="material-icons">{{ statusIcons[task.status] }}</span>
              </button>
              <div class="task-copy" @click="openTaskEditor(index)">
                <div class="task-title" :class="{ done: task.status === 'done' }">{{ task.title }}</div>
                <div class="task-meta">
                  <span>{{ task.group }}</span><span>{{ priorityLabels[task.priority] }}</span><span>{{ Math.round(task.progress) }}%</span>
                </div>
              </div>
              <div class="task-progress"><span :style="{ width: `${Math.max(0, Math.min(100, task.progress))}%`, background: task.color }" /></div>
              <q-btn flat round dense icon="edit" title="编辑任务" @click="openTaskEditor(index)" />
              <q-btn flat round dense icon="delete" color="negative" title="删除任务" @click="confirmRemoveTask(index)" />
            </div>
          </div>
        </q-tab-panel>

        <q-tab-panel name="plan" class="dashboard-panel plan-panel">
          <div class="section-toolbar plan-toolbar">
            <q-select :model-value="data.selectedPlanFile" dense outlined emit-value map-options :options="planOptions" label="计划文件" @update:model-value="selectPlan" />
            <q-btn flat round dense icon="add" title="新建计划" @click="planDialogOpen = true" />
            <q-space />
            <q-btn color="primary" dense icon="save" label="保存" :loading="dashboard.state.saving" @click="savePlan" />
          </div>
          <q-input v-model="data.planMarkdown" type="textarea" outlined autogrow class="plan-editor" input-class="plan-input" placeholder="Markdown 日计划" />
          <div class="file-hint">novel-helper/dashboard/plan/{{ data.selectedPlanFile }}</div>
        </q-tab-panel>

        <q-tab-panel name="year" class="dashboard-panel">
          <div class="section-toolbar year-toolbar">
            <q-select :model-value="data.selectedYearPlanYear" dense outlined emit-value map-options :options="yearOptions" label="年份" @update:model-value="selectYear" />
            <q-btn flat round dense icon="add" title="新建年份" @click="yearDialogOpen = true" />
            <q-space />
            <q-btn color="primary" dense icon="save" label="保存" :loading="dashboard.state.saving" @click="saveYear" />
          </div>
          <div class="year-fields">
            <q-input v-model="data.yearPlan.title" dense outlined label="年度主题" />
            <q-input v-model="data.yearPlan.category" dense outlined label="分类" />
            <q-input v-model="data.yearPlan.summary" dense outlined type="textarea" autogrow label="年度摘要" class="wide-field" />
            <q-input :model-value="data.yearPlan.tags.join(', ')" dense outlined label="标签" class="wide-field" @update:model-value="updateYearTags" />
          </div>
          <div class="goal-heading"><span>年度目标</span><q-btn flat dense icon="add" label="添加目标" @click="addGoal" /></div>
          <div v-if="!data.yearPlan.goals.length" class="section-empty compact">暂无年度目标</div>
          <div v-for="(goal, index) in data.yearPlan.goals" :key="goal.id" class="goal-row">
            <q-input v-model="goal.title" dense borderless label="目标" class="goal-title" />
            <q-select v-model="goal.quarter" dense borderless :options="quarterOptions" label="季度" />
            <q-select v-model="goal.status" dense borderless emit-value map-options :options="statusOptions" label="状态" />
            <div class="goal-slider"><q-slider v-model="goal.progress" :min="0" :max="100" label /> </div>
            <q-btn flat round dense icon="delete" title="删除目标" color="negative" @click="data.yearPlan.goals.splice(index, 1)" />
          </div>
        </q-tab-panel>
      </q-tab-panels>
    </template>

    <q-dialog v-model="taskDialogOpen">
      <q-card class="editor-dialog">
        <q-card-section class="dialog-title">{{ editingTaskIndex === null ? '新建任务' : '编辑任务' }}</q-card-section>
        <q-card-section class="dialog-fields">
          <q-input v-model="taskDraft.title" dense outlined label="标题" class="wide-field" autofocus />
          <q-input v-model="taskDraft.description" dense outlined type="textarea" autogrow label="描述" class="wide-field" />
          <q-input v-model="taskDraft.group" dense outlined label="分组" />
          <q-input v-model="taskDraft.tags" dense outlined label="标签（逗号分隔）" />
          <q-select v-model="taskDraft.status" dense outlined emit-value map-options :options="statusOptions" label="状态" />
          <q-select v-model="taskDraft.priority" dense outlined emit-value map-options :options="priorityOptions" label="优先级" />
          <q-input v-model="taskDraft.start" dense outlined type="datetime-local" label="开始" stack-label />
          <q-input v-model="taskDraft.end" dense outlined type="datetime-local" label="结束" stack-label />
          <div class="wide-field slider-field"><span>进度 {{ taskDraft.progress }}%</span><q-slider v-model="taskDraft.progress" :min="0" :max="100" label /></div>
        </q-card-section>
        <q-card-actions align="right"><q-btn flat label="取消" v-close-popup /><q-btn color="primary" icon="save" label="保存" :disable="!taskDraft.title.trim()" @click="saveTask" /></q-card-actions>
      </q-card>
    </q-dialog>

    <q-dialog v-model="planDialogOpen">
      <q-card class="small-dialog"><q-card-section class="dialog-title">新建日计划</q-card-section><q-card-section><q-input v-model="newPlanName" dense outlined autofocus label="文件名" hint="自动补 .md，重名会追加序号" @keyup.enter="addPlan" /></q-card-section><q-card-actions align="right"><q-btn flat label="取消" v-close-popup /><q-btn color="primary" icon="add" label="创建" @click="addPlan" /></q-card-actions></q-card>
    </q-dialog>

    <q-dialog v-model="yearDialogOpen">
      <q-card class="small-dialog"><q-card-section class="dialog-title">打开或新建年计划</q-card-section><q-card-section><q-input v-model.number="newYear" dense outlined type="number" min="1900" max="3000" label="年份" autofocus @keyup.enter="openYear" /></q-card-section><q-card-actions align="right"><q-btn flat label="取消" v-close-popup /><q-btn color="primary" icon="calendar_month" label="打开" @click="openYear" /></q-card-actions></q-card>
    </q-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { Dialog, useQuasar } from 'quasar';
import { useProjectStore } from 'src/stores/project';
import { useDashboardStore } from 'src/stores/dashboard';
import { type CodeTask, type TaskPriority, type TaskStatus, type YearQuarter } from 'src/services/dashboardCompatibility';

const project = useProjectStore();
const dashboard = useDashboardStore();
const $q = useQuasar();
const activeSection = ref<'tasks' | 'plan' | 'year'>('tasks');
const data = computed(() => dashboard.state.data);
const projectName = computed(() => project.state.status?.project?.name || project.state.root?.name || '未打开工作区');
const taskSummary = computed(() => {
  const tasks = data.value?.tasks || [];
  return `${tasks.filter((task) => task.status !== 'done').length} 项待完成 / ${tasks.length} 项总计`;
});

const statusLabels: Record<TaskStatus, string> = { todo: '待办', doing: '进行中', done: '已完成' };
const statusIcons: Record<TaskStatus, string> = { todo: 'radio_button_unchecked', doing: 'pending', done: 'check_circle' };
const priorityLabels: Record<TaskPriority, string> = { low: '低优先级', medium: '中优先级', high: '高优先级' };
const statusOptions = Object.entries(statusLabels).map(([value, label]) => ({ value, label }));
const priorityOptions = Object.entries(priorityLabels).map(([value, label]) => ({ value, label }));
const quarterOptions: YearQuarter[] = ['Q1', 'Q2', 'Q3', 'Q4'];
const planOptions = computed(() => (data.value?.planFiles || []).map((name) => ({ value: name, label: name })));
const yearOptions = computed(() => (data.value?.yearPlanFiles || []).map((year) => ({ value: year, label: String(year) })));

const taskDialogOpen = ref(false);
const editingTaskIndex = ref<number | null>(null);
const taskDraft = reactive({ title: '', description: '', group: '默认', tags: '', status: 'todo' as TaskStatus, priority: 'medium' as TaskPriority, start: '', end: '', progress: 0 });
const planDialogOpen = ref(false);
const newPlanName = ref('');
const yearDialogOpen = ref(false);
const newYear = ref(new Date().getFullYear());

function toLocalInput(timestamp: number): string {
  const date = new Date(timestamp - new Date(timestamp).getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
}

function openWorkspace() { window.dispatchEvent(new CustomEvent('open-workspace-requested')); }
async function reload() { await dashboard.load(project.state.root); }

function openTaskEditor(index?: number) {
  const task = index === undefined ? null : data.value?.tasks[index];
  editingTaskIndex.value = index ?? null;
  taskDraft.title = task?.title || '';
  taskDraft.description = task?.description || '';
  taskDraft.group = task?.group || '默认';
  taskDraft.tags = task?.tags.join(', ') || '';
  taskDraft.status = task?.status || 'todo';
  taskDraft.priority = task?.priority || 'medium';
  taskDraft.start = toLocalInput(task?.start || Date.now());
  taskDraft.end = toLocalInput(task?.end || Date.now());
  taskDraft.progress = task?.progress || 0;
  taskDialogOpen.value = true;
}

async function saveTask() {
  const payload: Partial<CodeTask> = { title: taskDraft.title.trim(), description: taskDraft.description, group: taskDraft.group.trim() || '默认', tags: taskDraft.tags.split(/[,，;；、]/u).map((tag) => tag.trim()).filter(Boolean), status: taskDraft.status, priority: taskDraft.priority, start: new Date(taskDraft.start).getTime(), end: new Date(taskDraft.end).getTime(), progress: taskDraft.progress };
  try {
    if (editingTaskIndex.value === null) await dashboard.addTask(payload);
    else await dashboard.replaceTask(editingTaskIndex.value, payload);
    taskDialogOpen.value = false;
    notifySaved('任务已保存');
  } catch (error) { notifyError(error); }
}

async function cycleTaskStatus(index: number) {
  const task = data.value?.tasks[index];
  if (!task) return;
  const next: TaskStatus = task.status === 'todo' ? 'doing' : task.status === 'doing' ? 'done' : 'todo';
  try { await dashboard.replaceTask(index, { status: next, progress: next === 'done' ? 100 : task.progress }); } catch (error) { notifyError(error); }
}

function confirmRemoveTask(index: number) {
  const task = data.value?.tasks[index];
  if (!task) return;
  Dialog.create({ title: '删除任务', message: `确认删除“${task.title}”？`, cancel: true, ok: { label: '删除', color: 'negative' } }).onOk(() => {
    void dashboard.removeTask(index).catch(notifyError);
  });
}

async function selectPlan(value: string | null) { if (!value) return; try { await dashboard.selectPlan(value); } catch (error) { notifyError(error); } }
async function savePlan() { try { await dashboard.persistPlan(); notifySaved('日计划已保存'); } catch (error) { notifyError(error); } }
async function addPlan() { try { await dashboard.addPlan(newPlanName.value); newPlanName.value = ''; planDialogOpen.value = false; notifySaved('日计划已创建'); } catch (error) { notifyError(error); } }
async function selectYear(value: number | null) { if (!value) return; try { await dashboard.selectYear(value); } catch (error) { notifyError(error); } }
async function openYear() { try { await dashboard.selectYear(newYear.value); yearDialogOpen.value = false; } catch (error) { notifyError(error); } }
async function saveYear() { try { await dashboard.persistYearPlan(); notifySaved('年计划已保存'); } catch (error) { notifyError(error); } }
function updateYearTags(value: string | number | null) { if (data.value) data.value.yearPlan.tags = String(value || '').split(/[,，;；、]/u).map((tag) => tag.trim()).filter(Boolean); }
function addGoal() { if (!data.value) return; data.value.yearPlan.goals.push({ id: `yg-${Date.now()}`, title: '新目标', quarter: 'Q1', status: 'todo', progress: 0 }); }
function notifySaved(message: string) { $q.notify({ type: 'positive', message }); window.dispatchEvent(new CustomEvent('workspace-files-changed')); }
function notifyError(error: unknown) { $q.notify({ type: 'negative', message: error instanceof Error ? error.message : String(error) }); }

watch(() => project.state.root, (root) => { void dashboard.load(root); });
onMounted(() => { if (dashboard.state.root !== project.state.root) void dashboard.load(project.state.root); });
</script>

<style scoped>
.dashboard-workspace { height: 100%; min-height: 0; display: flex; flex-direction: column; color: var(--vscode-text); background: var(--vscode-main-bg); }
.dashboard-header { min-height: 58px; padding: 10px 16px; border-bottom: 1px solid var(--vscode-border); display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.dashboard-title { font-size: 17px; font-weight: 600; } .dashboard-subtitle, .file-hint { color: var(--vscode-muted); font-size: 12px; }
.dashboard-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; color: var(--vscode-muted); text-align: center; padding: 24px; }
.dashboard-empty .material-icons { font-size: 44px; color: var(--vscode-accent); }
.dashboard-error { border-left: 3px solid #d35f68; background: rgba(211,95,104,.1); }
.dashboard-tabs { flex: 0 0 auto; border-bottom: 1px solid var(--vscode-border); }
.dashboard-panels { flex: 1; min-height: 0; background: transparent; }
.dashboard-panel { height: 100%; overflow-y: auto; padding: 14px 16px 28px; }
.section-toolbar { display: flex; min-height: 42px; align-items: center; gap: 8px; margin-bottom: 10px; }
.section-summary { color: var(--vscode-muted); font-size: 13px; margin-right: auto; }
.section-empty { padding: 54px 12px; color: var(--vscode-muted); text-align: center; border-top: 1px solid var(--vscode-border); }
.section-empty.compact { padding: 22px 12px; }
.task-list { border-top: 1px solid var(--vscode-border); }
.task-row { min-height: 66px; display: grid; grid-template-columns: 36px minmax(150px, 1fr) minmax(80px, 180px) 36px 36px; align-items: center; gap: 8px; border-bottom: 1px solid var(--vscode-border); }
.status-button { width: 36px; height: 36px; border: 0; background: transparent; color: var(--vscode-accent); cursor: pointer; }
.task-copy { min-width: 0; cursor: pointer; } .task-title { font-size: 14px; overflow-wrap: anywhere; } .task-title.done { text-decoration: line-through; color: var(--vscode-muted); }
.task-meta { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 4px; color: var(--vscode-muted); font-size: 11px; }
.task-progress { height: 4px; background: var(--vscode-border); overflow: hidden; } .task-progress span { display: block; height: 100%; }
.plan-toolbar :deep(.q-field) { min-width: min(260px, 62vw); } .plan-editor { margin-top: 8px; } .plan-editor :deep(textarea) { min-height: 42vh; font-family: Consolas, 'Courier New', monospace; line-height: 1.65; }
.file-hint { padding-top: 8px; overflow-wrap: anywhere; }
.year-toolbar :deep(.q-field) { width: 140px; } .year-fields, .dialog-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.wide-field { grid-column: 1 / -1; } .goal-heading { display: flex; align-items: center; justify-content: space-between; margin-top: 18px; padding-top: 10px; border-top: 1px solid var(--vscode-border); font-weight: 600; }
.goal-row { display: grid; grid-template-columns: minmax(180px, 1fr) 90px 110px minmax(100px, 180px) 36px; gap: 8px; align-items: center; border-bottom: 1px solid var(--vscode-border); }
.goal-slider { padding: 0 8px; } .editor-dialog { width: min(660px, calc(100vw - 24px)); max-width: 660px; border-radius: 6px; } .small-dialog { width: min(420px, calc(100vw - 24px)); border-radius: 6px; }
.dialog-title { font-size: 17px; font-weight: 600; } .slider-field { color: var(--vscode-muted); font-size: 12px; }
@media (max-width: 680px) {
  .dashboard-header { min-height: 52px; padding: 8px 12px; } .dashboard-panel { padding: 10px 12px 24px; }
  .task-row { grid-template-columns: 36px minmax(0, 1fr) 36px 36px; padding: 5px 0; } .task-progress { grid-column: 2 / -1; width: 100%; }
  .plan-toolbar { flex-wrap: wrap; } .plan-toolbar :deep(.q-field) { min-width: 0; width: calc(100% - 48px); }
  .year-fields, .dialog-fields { grid-template-columns: 1fr; } .wide-field { grid-column: auto; }
  .goal-row { grid-template-columns: minmax(0, 1fr) 64px 92px 36px; padding-bottom: 6px; } .goal-slider { grid-column: 1 / -1; }
}
</style>
