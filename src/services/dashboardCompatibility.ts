import JSON5 from 'json5';
import Fs, { type FsEntry } from 'src/services/filesystem';
import {
  readProjectText,
  resolveProjectEntry,
  writeProjectText,
} from 'src/services/projectCompatibility';

export const DASHBOARD_PATHS = {
  root: 'novel-helper/dashboard',
  layout: 'novel-helper/dashboard/layout.json',
  tasks: 'novel-helper/dashboard/tasks.json5',
  legacyPlan: 'novel-helper/dashboard/plan.md',
  planDir: 'novel-helper/dashboard/plan',
  yearPlanDir: 'novel-helper/dashboard/year-plan',
} as const;

export type TaskStatus = 'todo' | 'doing' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';
export type YearQuarter = 'Q1' | 'Q2' | 'Q3' | 'Q4';

export type CodeSubTask = Record<string, unknown> & {
  id: string;
  title: string;
  done: boolean;
};

export type CodeTask = Record<string, unknown> & {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  tags: string[];
  group: string;
  start: number;
  end: number;
  progress: number;
  color: string;
  subtasks: CodeSubTask[];
};

export type YearPlanGoal = Record<string, unknown> & {
  id: string;
  title: string;
  quarter: YearQuarter;
  status: TaskStatus;
  progress: number;
};

export type YearPlan = Record<string, unknown> & {
  year: number;
  title: string;
  category: string;
  summary: string;
  progress: number;
  completedGoals: number;
  totalGoals: number;
  tags: string[];
  goals: YearPlanGoal[];
};

export interface DashboardSnapshot {
  layout: Record<string, unknown>;
  tasks: CodeTask[];
  planFiles: string[];
  selectedPlanFile: string;
  planMarkdown: string;
  yearPlanFiles: number[];
  selectedYearPlanYear: number;
  yearPlan: YearPlan;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function toTimestamp(value: unknown, fallback: string): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const timestamp = new Date(value).getTime();
    if (!Number.isNaN(timestamp)) return timestamp;
  }
  return new Date(fallback).getTime();
}

function clampPercent(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(100, Math.max(0, Math.round(number))) : 0;
}

function normalizeStatus(value: unknown): TaskStatus {
  return value === 'doing' || value === 'done' ? value : 'todo';
}

function normalizePriority(value: unknown): TaskPriority {
  return value === 'low' || value === 'high' ? value : 'medium';
}

function normalizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(String).map((item) => item.trim()).filter(Boolean);
}

export function normalizeDashboardTask(value: unknown): CodeTask {
  const source = isRecord(value) ? value : {};
  const subtasks = Array.isArray(source.subtasks) ? source.subtasks : [];
  return {
    ...source,
    id: typeof source.id === 'string' && source.id ? source.id : `t-${Date.now()}`,
    title: typeof source.title === 'string' && source.title ? source.title : '新任务',
    description: typeof source.description === 'string' ? source.description : '',
    status: normalizeStatus(source.status),
    priority: normalizePriority(source.priority),
    tags: normalizeStringArray(source.tags),
    group: typeof source.group === 'string' && source.group ? source.group : '默认',
    start: toTimestamp(source.start, '2026-04-21'),
    end: toTimestamp(source.end, '2026-04-23'),
    progress: typeof source.progress === 'number' ? source.progress : 0,
    color: typeof source.color === 'string' && source.color ? source.color : '#d94a9b',
    subtasks: subtasks.map((subtask) => {
      const item = isRecord(subtask) ? subtask : {};
      return {
        ...item,
        id: typeof item.id === 'string' && item.id ? item.id : `s-${Date.now()}`,
        title: typeof item.title === 'string' ? item.title : '',
        done: !!item.done,
      };
    }),
  };
}

function migrateGanttTask(value: unknown): CodeTask {
  const source = isRecord(value) ? value : {};
  return normalizeDashboardTask({
    ...source,
    description: '',
    priority: 'medium',
    tags: [],
    start: toTimestamp(source.start, '2026-04-16'),
    end: toTimestamp(source.end, '2026-04-21'),
    subtasks: [],
  });
}

function migrateDailyTask(value: unknown): CodeTask {
  const source = isRecord(value) ? value : {};
  const done = source.status === 'done';
  return normalizeDashboardTask({
    ...source,
    description: typeof source.note === 'string' ? source.note : '',
    status: done ? 'done' : 'todo',
    priority: 'medium',
    tags: [],
    group: '日常',
    start: new Date('2026-04-21').getTime(),
    end: new Date('2026-04-23').getTime(),
    progress: done ? 100 : 0,
    color: '#d94a9b',
    subtasks: [],
  });
}

export function parseDashboardTasks(
  tasksContent: string | null,
  legacyLayout: Record<string, unknown> = {},
): CodeTask[] {
  if (tasksContent !== null) {
    const parsed: unknown = JSON5.parse(tasksContent);
    if (!Array.isArray(parsed)) throw new Error('tasks.json5 顶层必须是数组');
    return parsed.map(normalizeDashboardTask);
  }
  if (Array.isArray(legacyLayout.tasks)) {
    return legacyLayout.tasks.map(normalizeDashboardTask);
  }
  return [
    ...(Array.isArray(legacyLayout.ganttTasks) ? legacyLayout.ganttTasks.map(migrateGanttTask) : []),
    ...(Array.isArray(legacyLayout.dailyTasks) ? legacyLayout.dailyTasks.map(migrateDailyTask) : []),
  ];
}

export function serializeDashboardTasks(tasks: CodeTask[]): string {
  return `${JSON5.stringify(tasks, null, 2)}\n`;
}

export function normalizePlanFileName(value: unknown): string {
  const raw = typeof value === 'string' && value.trim() ? value.trim() : 'plan.md';
  const baseName = raw.replace(/\\/gu, '/').split('/').pop() || 'plan.md';
  // Matches Code's Windows-invalid and control-character filename filter.
  // eslint-disable-next-line no-control-regex
  const safeName = baseName.replace(/[<>:"/\\|?*\x00-\x1F]/gu, '-').trim();
  const withName = safeName && safeName !== '.md' ? safeName : 'plan.md';
  return withName.toLowerCase().endsWith('.md') ? withName : `${withName}.md`;
}

export function createPlanMarkdown(fileName: unknown, now = new Date()): string {
  const normalized = normalizePlanFileName(fileName);
  const title = normalized.slice(0, -3);
  return ['---', `date: ${now.toISOString().slice(0, 10)}`, 'tags: plan', '---', '', `## ${title}`, ''].join('\n');
}

export function normalizeYear(value: unknown, fallback = new Date().getFullYear()): number {
  const year = Number(value);
  if (!Number.isFinite(year)) return fallback;
  const rounded = Math.round(year);
  return rounded >= 1900 && rounded <= 3000 ? rounded : fallback;
}

export function createYearPlan(yearValue: unknown): YearPlan {
  const year = normalizeYear(yearValue);
  return {
    year,
    title: `${year} 年计划`,
    category: '写作',
    summary: '',
    progress: 0,
    completedGoals: 0,
    totalGoals: 0,
    tags: [],
    goals: [],
  };
}

export function normalizeYearPlan(value: unknown, fallbackYear: number): YearPlan {
  const source = isRecord(value) ? value : {};
  const year = normalizeYear(source.year, fallbackYear);
  const goals = (Array.isArray(source.goals) ? source.goals : []).map((goal, index) => {
    const item = isRecord(goal) ? goal : {};
    const quarter = ['Q1', 'Q2', 'Q3', 'Q4'].includes(String(item.quarter))
      ? (item.quarter as YearQuarter)
      : (['Q1', 'Q2', 'Q3', 'Q4'][index % 4] as YearQuarter);
    return {
      ...item,
      id: typeof item.id === 'string' && item.id ? item.id : `yg-${Date.now()}-${index}`,
      title: typeof item.title === 'string' && item.title ? item.title : '年度目标',
      quarter,
      status: normalizeStatus(item.status),
      progress: clampPercent(item.progress),
    };
  });
  const completedGoals = goals.filter((goal) => goal.status === 'done').length;
  const progress = goals.length
    ? goals.reduce((sum, goal) => sum + goal.progress, 0) / goals.length / 100
    : Math.min(1, Math.max(0, Number(source.progress) || 0));
  return {
    ...source,
    year,
    title: typeof source.title === 'string' && source.title ? source.title : `${year} 年计划`,
    category: typeof source.category === 'string' && source.category ? source.category : '写作',
    summary: typeof source.summary === 'string' ? source.summary : '',
    progress: Number(progress.toFixed(4)),
    completedGoals,
    totalGoals: goals.length,
    tags: normalizeStringArray(source.tags),
    goals,
  };
}

async function readLayout(root: FsEntry): Promise<Record<string, unknown>> {
  const content = await readProjectText(root, DASHBOARD_PATHS.layout);
  if (content === null) return {};
  const parsed: unknown = JSON.parse(content);
  if (!isRecord(parsed)) throw new Error('layout.json 顶层必须是对象');
  return parsed;
}

async function listFileNames(root: FsEntry, path: string, extension: string): Promise<string[]> {
  const directory = await resolveProjectEntry(root, path);
  if (!directory || directory.kind !== 'directory') return [];
  return (await Fs.list(directory))
    .filter((entry) => entry.kind === 'file' && entry.name.toLowerCase().endsWith(extension))
    .map((entry) => entry.name);
}

async function migrateLegacyPlan(root: FsEntry): Promise<void> {
  const [legacy, current] = await Promise.all([
    readProjectText(root, DASHBOARD_PATHS.legacyPlan),
    readProjectText(root, `${DASHBOARD_PATHS.planDir}/plan.md`),
  ]);
  if (legacy !== null && current === null) {
    await writeProjectText(root, `${DASHBOARD_PATHS.planDir}/plan.md`, legacy, { onlyIfMissing: true });
  }
}

export async function loadDashboard(root: FsEntry): Promise<DashboardSnapshot> {
  const layout = await readLayout(root);
  const tasks = parseDashboardTasks(await readProjectText(root, DASHBOARD_PATHS.tasks), layout);
  await migrateLegacyPlan(root);
  const planFiles = (await listFileNames(root, DASHBOARD_PATHS.planDir, '.md'))
    .map(normalizePlanFileName)
    .sort((left, right) => left.localeCompare(right, 'zh-CN'));
  let selectedPlanFile = normalizePlanFileName(layout.selectedPlanFile);
  if (planFiles.length && !planFiles.includes(selectedPlanFile)) selectedPlanFile = planFiles[0] || 'plan.md';
  const planMarkdown =
    (await readProjectText(root, `${DASHBOARD_PATHS.planDir}/${selectedPlanFile}`)) || '';

  const yearPlanFiles = (await listFileNames(root, DASHBOARD_PATHS.yearPlanDir, '.json'))
    .map((name) => Number(name.slice(0, -5)))
    .filter((year) => Number.isFinite(year) && year >= 1900 && year <= 3000)
    .sort((left, right) => right - left);
  let selectedYearPlanYear = normalizeYear(layout.selectedYearPlanYear);
  if (yearPlanFiles.length && !yearPlanFiles.includes(selectedYearPlanYear)) {
    selectedYearPlanYear = yearPlanFiles[0] || selectedYearPlanYear;
  }
  const yearPlanContent = await readProjectText(
    root,
    `${DASHBOARD_PATHS.yearPlanDir}/${selectedYearPlanYear}.json`,
  );
  const yearPlan = normalizeYearPlan(
    yearPlanContent === null ? createYearPlan(selectedYearPlanYear) : JSON.parse(yearPlanContent),
    selectedYearPlanYear,
  );
  return {
    layout,
    tasks,
    planFiles,
    selectedPlanFile,
    planMarkdown,
    yearPlanFiles,
    selectedYearPlanYear,
    yearPlan,
  };
}

export async function saveDashboardTasks(root: FsEntry, tasks: CodeTask[]): Promise<void> {
  await writeProjectText(root, DASHBOARD_PATHS.tasks, serializeDashboardTasks(tasks));
}

export async function updateDashboardLayout(
  root: FsEntry,
  changes: Pick<DashboardSnapshot, 'selectedPlanFile' | 'selectedYearPlanYear'>,
): Promise<Record<string, unknown>> {
  const layout = await readLayout(root);
  const next = {
    ...layout,
    selectedPlanFile: normalizePlanFileName(changes.selectedPlanFile),
    selectedYearPlanYear: normalizeYear(changes.selectedYearPlanYear),
  };
  await writeProjectText(root, DASHBOARD_PATHS.layout, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

export async function saveDashboardPlan(
  root: FsEntry,
  fileName: unknown,
  markdown: string,
): Promise<string> {
  const normalized = normalizePlanFileName(fileName);
  await writeProjectText(root, `${DASHBOARD_PATHS.planDir}/${normalized}`, markdown);
  return normalized;
}

export async function createDashboardPlan(
  root: FsEntry,
  requestedName: unknown,
  now = new Date(),
): Promise<string> {
  const normalized = normalizePlanFileName(requestedName);
  const extension = '.md';
  const base = normalized.slice(0, -extension.length);
  let candidate = normalized;
  let index = 2;
  while (await resolveProjectEntry(root, `${DASHBOARD_PATHS.planDir}/${candidate}`)) {
    candidate = `${base}-${index}${extension}`;
    index += 1;
  }
  await saveDashboardPlan(root, candidate, createPlanMarkdown(candidate, now));
  return candidate;
}

export async function saveYearPlan(root: FsEntry, plan: YearPlan): Promise<YearPlan> {
  const normalized = normalizeYearPlan(plan, plan.year);
  await writeProjectText(
    root,
    `${DASHBOARD_PATHS.yearPlanDir}/${normalized.year}.json`,
    `${JSON.stringify(normalized, null, 2)}\n`,
  );
  return normalized;
}
