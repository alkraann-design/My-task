/** Converts between app objects (epoch ms, camelCase) and database rows (ISO, snake_case). */
import type { Block, Role, Settings, SuggestionLog, Task } from '../domain/types';

const iso = (t: number | undefined | null) => (t === undefined || t === null ? null : new Date(t).toISOString());
const ms = (s: string | null | undefined) => (s ? new Date(s).getTime() : undefined);

export const TABLES = ['roles', 'tasks', 'blocks', 'suggestion_log'] as const;
export type Table = (typeof TABLES)[number];

export interface Collections {
  roles: Role[];
  tasks: Task[];
  blocks: Block[];
  suggestion_log: SuggestionLog[];
}

type Row = Record<string, unknown> & { id: string };

export const toRow: { [K in Table]: (x: Collections[K][number], i: number) => Row } = {
  roles: (r, i) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    weekly_hours_budget: r.weeklyHoursBudget,
    goals: r.goals,
    archived: r.archived,
    position: i,
  }),
  tasks: (t) => ({
    id: t.id,
    role_id: t.roleId,
    title: t.title,
    notes: t.notes ?? null,
    est_minutes: t.estMinutes,
    deadline: iso(t.deadline),
    importance: t.importance,
    goal_id: t.goalId ?? null,
    context: t.context ?? null,
    energy: t.energy ?? null,
    status: t.status,
    depends_on: t.dependsOn,
    postpone_count: t.postponeCount,
    created_at: iso(t.createdAt),
    done_at: iso(t.doneAt),
  }),
  blocks: (b) => ({
    id: b.id,
    role_id: b.roleId,
    task_id: b.taskId ?? null,
    title: b.title ?? null,
    starts_at: iso(b.start),
    ends_at: iso(b.end),
    locked: b.locked,
    rest: !!b.rest,
  }),
  suggestion_log: (l) => ({
    id: l.id,
    at: iso(l.at),
    trigger: l.trigger,
    window_start: iso(l.windowStart),
    window_end: iso(l.windowEnd),
    candidate_task_ids: l.candidateTaskIds,
    outcome: l.outcome,
    chosen_task_ids: l.chosenTaskIds,
  }),
};

/* eslint-disable @typescript-eslint/no-explicit-any */
export const fromRow: { [K in Table]: (r: any) => Collections[K][number] } = {
  roles: (r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    weeklyHoursBudget: Number(r.weekly_hours_budget),
    goals: r.goals ?? [],
    archived: r.archived,
  }),
  tasks: (r) => {
    const t: Task = {
      id: r.id,
      roleId: r.role_id,
      title: r.title,
      estMinutes: r.est_minutes,
      importance: r.importance,
      status: r.status,
      dependsOn: r.depends_on ?? [],
      postponeCount: r.postpone_count,
      createdAt: ms(r.created_at)!,
    };
    if (r.notes) t.notes = r.notes;
    if (r.deadline) t.deadline = ms(r.deadline);
    if (r.goal_id) t.goalId = r.goal_id;
    if (r.context) t.context = r.context;
    if (r.energy) t.energy = r.energy;
    if (r.done_at) t.doneAt = ms(r.done_at);
    return t;
  },
  blocks: (r) => {
    const b: Block = { id: r.id, roleId: r.role_id, start: ms(r.starts_at)!, end: ms(r.ends_at)!, locked: r.locked };
    if (r.task_id) b.taskId = r.task_id;
    if (r.title) b.title = r.title;
    if (r.rest) b.rest = true;
    return b;
  },
  suggestion_log: (r) => ({
    id: r.id,
    at: ms(r.at)!,
    trigger: r.trigger,
    windowStart: ms(r.window_start)!,
    windowEnd: ms(r.window_end)!,
    candidateTaskIds: r.candidate_task_ids ?? [],
    outcome: r.outcome,
    chosenTaskIds: r.chosen_task_ids ?? [],
  }),
};

/** Settings that follow the user across devices (onboarded included). */
export function settingsToRow(s: Settings) {
  return { settings: s };
}
export function settingsFromRow(r: { settings: Partial<Settings> } | null | undefined): Partial<Settings> | undefined {
  return r?.settings && Object.keys(r.settings).length ? r.settings : undefined;
}

/** Server rows come back in id order; restore the order the app shows. */
export function ordered(c: Collections, roleRows: { id: string; position?: number }[]): Collections {
  const pos = new Map(roleRows.map((r) => [r.id, r.position ?? 0]));
  return {
    roles: [...c.roles].sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0)),
    tasks: [...c.tasks].sort((a, b) => b.createdAt - a.createdAt),
    blocks: [...c.blocks].sort((a, b) => a.start - b.start),
    suggestion_log: [...c.suggestion_log].sort((a, b) => b.at - a.at),
  };
}
