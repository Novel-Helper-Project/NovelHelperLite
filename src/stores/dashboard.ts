import { reactive } from 'vue';
import type { FsEntry } from 'src/services/filesystem';
import {
  createDashboardPlan,
  createYearPlan,
  DASHBOARD_PATHS,
  loadDashboard,
  normalizeDashboardTask,
  normalizePlanFileName,
  normalizeYear,
  normalizeYearPlan,
  saveDashboardPlan,
  saveDashboardTasks,
  saveYearPlan,
  updateDashboardLayout,
  type CodeTask,
  type DashboardSnapshot,
} from 'src/services/dashboardCompatibility';
import { readProjectText } from 'src/services/projectCompatibility';

type DashboardState = {
  root: FsEntry | null;
  data: DashboardSnapshot | null;
  loading: boolean;
  saving: boolean;
  error: string;
};

const state = reactive<DashboardState>({
  root: null,
  data: null,
  loading: false,
  saving: false,
  error: '',
});

async function load(root: FsEntry | null): Promise<void> {
  state.root = root;
  state.data = null;
  state.error = '';
  if (!root) return;
  state.loading = true;
  try {
    state.data = await loadDashboard(root);
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
  } finally {
    state.loading = false;
  }
}

async function runSave(action: (root: FsEntry, data: DashboardSnapshot) => Promise<void>) {
  if (!state.root || !state.data) throw new Error('请先打开一个工作区');
  state.saving = true;
  state.error = '';
  try {
    await action(state.root, state.data);
  } catch (error) {
    state.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    state.saving = false;
  }
}

async function persistTasks(): Promise<void> {
  await runSave(async (root, data) => saveDashboardTasks(root, data.tasks));
}

async function addTask(task: Partial<CodeTask>): Promise<void> {
  if (!state.data) throw new Error('工作台尚未加载');
  state.data.tasks.push(normalizeDashboardTask(task));
  await persistTasks();
}

async function replaceTask(index: number, task: Partial<CodeTask>): Promise<void> {
  if (!state.data?.tasks[index]) return;
  state.data.tasks[index] = normalizeDashboardTask({ ...state.data.tasks[index], ...task });
  await persistTasks();
}

async function removeTask(index: number): Promise<void> {
  if (!state.data?.tasks[index]) return;
  state.data.tasks.splice(index, 1);
  await persistTasks();
}

async function persistPlan(): Promise<void> {
  await runSave(async (root, data) => {
    data.selectedPlanFile = await saveDashboardPlan(
      root,
      data.selectedPlanFile,
      data.planMarkdown,
    );
    data.layout = await updateDashboardLayout(root, data);
    if (!data.planFiles.includes(data.selectedPlanFile)) data.planFiles.push(data.selectedPlanFile);
  });
}

async function selectPlan(fileName: string): Promise<void> {
  await runSave(async (root, data) => {
    if (data.planMarkdown || data.planFiles.includes(data.selectedPlanFile)) {
      await saveDashboardPlan(root, data.selectedPlanFile, data.planMarkdown);
    }
    data.selectedPlanFile = normalizePlanFileName(fileName);
    data.planMarkdown =
      (await readProjectText(root, `${DASHBOARD_PATHS.planDir}/${data.selectedPlanFile}`)) || '';
    data.layout = await updateDashboardLayout(root, data);
  });
}

async function addPlan(fileName: string): Promise<void> {
  await runSave(async (root, data) => {
    const created = await createDashboardPlan(root, fileName);
    data.planFiles = [...data.planFiles, created].sort((left, right) =>
      left.localeCompare(right, 'zh-CN'),
    );
    data.selectedPlanFile = created;
    data.planMarkdown =
      (await readProjectText(root, `${DASHBOARD_PATHS.planDir}/${created}`)) || '';
    data.layout = await updateDashboardLayout(root, data);
  });
}

async function persistYearPlan(): Promise<void> {
  await runSave(async (root, data) => {
    data.yearPlan = await saveYearPlan(root, data.yearPlan);
    data.selectedYearPlanYear = data.yearPlan.year;
    if (!data.yearPlanFiles.includes(data.yearPlan.year)) {
      data.yearPlanFiles = [data.yearPlan.year, ...data.yearPlanFiles].sort((a, b) => b - a);
    }
    data.layout = await updateDashboardLayout(root, data);
  });
}

async function selectYear(yearValue: number): Promise<void> {
  await runSave(async (root, data) => {
    const year = normalizeYear(yearValue, data.selectedYearPlanYear);
    const content = await readProjectText(root, `${DASHBOARD_PATHS.yearPlanDir}/${year}.json`);
    data.selectedYearPlanYear = year;
    data.yearPlan = normalizeYearPlan(
      content === null ? createYearPlan(year) : JSON.parse(content),
      year,
    );
    if (!data.yearPlanFiles.includes(year)) data.yearPlanFiles = [year, ...data.yearPlanFiles];
    data.layout = await updateDashboardLayout(root, data);
  });
}

export function useDashboardStore() {
  return {
    state,
    load,
    persistTasks,
    addTask,
    replaceTask,
    removeTask,
    persistPlan,
    selectPlan,
    addPlan,
    persistYearPlan,
    selectYear,
  };
}
