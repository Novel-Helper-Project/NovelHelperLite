import { describe, expect, it } from 'vitest';
import {
  createPlanMarkdown,
  normalizeDashboardTask,
  normalizePlanFileName,
  normalizeYearPlan,
  parseDashboardTasks,
  serializeDashboardTasks,
} from '../src/services/dashboardCompatibility';

describe('Code dashboard compatibility', () => {
  it('round-trips the unified tasks.json5 array and preserves unknown fields', () => {
    const [task] = parseDashboardTasks(`[{ id: 'a', title: '写第一章', future: { value: 1 } }]`);
    expect(task?.status).toBe('todo');
    expect(task?.future).toEqual({ value: 1 });
    const [roundTrip] = parseDashboardTasks(serializeDashboardTasks(task ? [task] : []));
    expect(roundTrip?.future).toEqual({ value: 1 });
  });

  it('migrates legacy gantt and daily tasks into the Code task model', () => {
    const tasks = parseDashboardTasks(null, {
      ganttTasks: [{ id: 'g', title: '大纲', group: '写作', status: 'doing', progress: 50 }],
      dailyTasks: [{ id: 'd', title: '记录灵感', status: 'done', note: '手机便签' }],
    });
    expect(tasks).toHaveLength(2);
    expect(tasks[0]).toMatchObject({ id: 'g', group: '写作', priority: 'medium' });
    expect(tasks[1]).toMatchObject({
      id: 'd',
      group: '日常',
      progress: 100,
      description: '手机便签',
    });
  });

  it('uses the same plan filename sanitation and template layout as Code', () => {
    expect(normalizePlanFileName('../第一卷:计划')).toBe('第一卷-计划.md');
    expect(normalizePlanFileName('.md')).toBe('plan.md');
    expect(createPlanMarkdown('今日.md', new Date('2026-08-31T23:00:00+08:00'))).toBe(
      '---\ndate: 2026-08-31\ntags: plan\n---\n\n## 今日\n',
    );
  });

  it('normalizes year goals without deleting extension fields', () => {
    const plan = normalizeYearPlan(
      {
        year: 2027,
        title: '完成长篇',
        future: true,
        goals: [
          { id: 'goal', title: '第一卷', quarter: 'Q2', status: 'done', progress: 120, extra: 1 },
        ],
      },
      2026,
    );
    expect(plan).toMatchObject({ year: 2027, completedGoals: 1, totalGoals: 1, future: true });
    expect(plan.goals[0]).toMatchObject({ progress: 100, extra: 1 });
  });

  it('normalizes a current task without losing subtasks or custom data', () => {
    const task = normalizeDashboardTask({
      id: 't',
      title: '任务',
      status: 'doing',
      priority: 'high',
      custom: 'kept',
      subtasks: [{ id: 's', title: '步骤', done: true, customSubtask: 2 }],
    });
    expect(task.custom).toBe('kept');
    expect(task.subtasks[0]?.customSubtask).toBe(2);
  });

  it('keeps explicitly empty goals and stored progress instead of restoring example data', () => {
    const fallback = normalizeYearPlan({ goals: [{ title: '示例目标', status: 'todo' }] }, 2026);
    expect(
      normalizeYearPlan({ goals: [], progress: 0.17, extra: { enabled: true } }, 2026, fallback),
    ).toMatchObject({ goals: [], progress: 0.17, totalGoals: 0, extra: { enabled: true } });
    expect(normalizeYearPlan({ goals: [{ progress: 20 }, { progress: 60 }] }, 2026).progress).toBe(
      0.4,
    );
    expect(parseDashboardTasks('[]', { tasks: [{ title: '旧任务' }] })).toEqual([]);
    expect(() => parseDashboardTasks('{}')).toThrow('数组');
  });
});
