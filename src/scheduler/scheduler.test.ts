import { describe, expect, it } from 'vitest';
import type { Block, Role, Settings, Task } from '../domain/types';
import { MIN } from '../domain/time';
import {
  dayLoadMinutes,
  findConflicts,
  findNewSlot,
  planAccept,
  rankCandidates,
  suggest,
  windowAround,
  windowMinutes,
} from './index';

const settings: Settings = { dayStart: 8 * 60, dayEnd: 22 * 60, dailyLoadHours: 9, automation: 'suggest', autoFocus: false, onboarded: true };
// Sunday 3 Jan 2027, local time.
const at = (day: number, h: number, m = 0) => new Date(2027, 0, 3 + day, h, m).getTime();
const MON = 1, TUE = 2, WED = 3, THU = 4;

const roles: Role[] = [
  { id: 'study', name: 'לימודים', color: '#4f46e5', weeklyHoursBudget: 20, goals: [{ id: 'g1', title: 'סיום סמסטר' }], archived: false },
  { id: 'work', name: 'עבודה', color: '#0d9488', weeklyHoursBudget: 16, goals: [], archived: false },
  { id: 'home', name: 'בית', color: '#db2777', weeklyHoursBudget: 10, goals: [], archived: false },
];

function task(p: Partial<Task> & Pick<Task, 'id'>): Task {
  return { roleId: 'study', title: p.id, estMinutes: 30, importance: 2, status: 'open', dependsOn: [], postponeCount: 0, createdAt: 0, ...p };
}
let n = 0;
const id = () => `n${++n}`;
function block(p: Partial<Block> & Pick<Block, 'id' | 'start' | 'end'>): Block {
  return { roleId: 'work', locked: false, ...p };
}

describe('scenario 1: shift cancelled (Noa)', () => {
  const now = at(TUE, 9);
  const tasks = [
    task({ id: 'project', estMinutes: 180, importance: 3, goalId: 'g1', deadline: at(THU, 23, 59) }),
    task({ id: 'volunteer', roleId: 'home', estMinutes: 60, importance: 1 }),
    task({ id: 'reading', estMinutes: 45, importance: 1 }),
  ];
  // The shift on Tuesday 14–18 was removed; project is planned for Wednesday evening.
  const blocks = [block({ id: 'wed-project', roleId: 'study', taskId: 'project', start: at(WED, 18), end: at(WED, 21) })];

  it('finds the 4 hour window the shift left', () => {
    const w = windowAround(blocks, at(TUE, 14), at(TUE, 18), { ...settings, dayStart: 14 * 60, dayEnd: 18 * 60 }, now)!;
    expect(windowMinutes(w)).toBe(240);
  });

  it('suggests the project first and explains why', () => {
    const window = { start: at(TUE, 14), end: at(TUE, 18) };
    const r = suggest({ window, tasks, blocks, roles, settings, now });
    expect(r.candidates[0].taskId).toBe('project');
    expect(r.candidates[0].minutes).toBe(180);
    expect(r.candidates[0].reason).toContain('הדדליין ביום חמישי');
    expect(r.candidates[0].reason).toContain('מקדים ממחר');
    expect(r.recommendRest).toBe(false);
  });

  it('frees Wednesday evening when accepted, leaving one hour free', () => {
    const window = { start: at(TUE, 14), end: at(TUE, 18) };
    const [c] = suggest({ window, tasks, blocks, roles, settings, now }).candidates;
    const plan = planAccept(window, [c], tasks, blocks, id);
    expect(plan.remove).toEqual(['wed-project']);
    expect(plan.add).toHaveLength(1);
    expect(plan.add[0].start).toBe(at(TUE, 14));
    expect(plan.add[0].end).toBe(at(TUE, 17));
  });
});

describe('scenario 2: meeting ended early (Michal)', () => {
  const now = at(MON, 10, 20);
  const tasks = [
    task({ id: 'client-mail', roleId: 'work', estMinutes: 15, importance: 2, deadline: at(MON, 18) }),
    task({ id: 'doctor', roleId: 'home', estMinutes: 10, importance: 2, deadline: at(WED, 12) }),
    task({ id: 'report', roleId: 'work', estMinutes: 120, importance: 1 }),
  ];
  // Meeting was 10:00–11:00, ended at 10:20; next meeting at 11:00.
  const blocks = [
    block({ id: 'meeting', title: 'ישיבת צוות', start: at(MON, 10), end: at(MON, 10, 20) }),
    block({ id: 'next', title: 'פגישה', start: at(MON, 11), end: at(MON, 12) }),
  ];

  it('offers both short tasks for the 40 minutes', () => {
    const w = windowAround(blocks, at(MON, 10, 20), at(MON, 11), settings, now)!;
    expect(windowMinutes(w)).toBe(40);
    const r = suggest({ window: w, tasks, blocks, roles, settings, now });
    const top2 = r.candidates.slice(0, 2).map((c) => c.taskId).sort();
    expect(top2).toEqual(['client-mail', 'doctor']);
  });

  it('places two chosen tasks back to back', () => {
    const w = { start: at(MON, 10, 20), end: at(MON, 11) };
    const r = suggest({ window: w, tasks, blocks, roles, settings, now });
    const chosen = r.candidates.filter((c) => c.taskId !== 'report');
    const plan = planAccept(w, chosen, tasks, blocks, id);
    expect(plan.add).toHaveLength(2);
    expect(plan.add[1].start).toBe(plan.add[0].end);
    expect(plan.add[1].end).toBeLessThanOrEqual(w.end);
  });

  it('offers a long task only as a split part', () => {
    const w = { start: at(MON, 10, 20), end: at(MON, 11) };
    const report = rankCandidates({ window: w, tasks, blocks, roles, settings, now }).find((c) => c.taskId === 'report')!;
    expect(report.split).toBe(true);
    expect(report.minutes).toBe(40);
  });
});

describe('scenario 3: overloaded day (Dani)', () => {
  const blocks = [
    block({ id: 'clients', start: at(MON, 8), end: at(MON, 16) }),
    block({ id: 'training', title: 'אימון', start: at(MON, 17), end: at(MON, 19), locked: true }),
    block({ id: 'new-meeting', start: at(MON, 15), end: at(MON, 16, 30) }),
  ];

  it('detects overload and conflicts', () => {
    expect(dayLoadMinutes(blocks, at(MON, 0)) / 60).toBeGreaterThan(settings.dailyLoadHours);
    expect([...findConflicts(blocks)].sort()).toEqual(['clients', 'new-meeting']);
  });

  it('moves a postponed task to a day under budget, never onto the locked training', () => {
    const t = task({ id: 'invoice', roleId: 'work', estMinutes: 60, deadline: at(THU, 20) });
    const slot = findNewSlot(t, 60, blocks, settings, at(MON, 8))!;
    expect(new Date(slot.start).getDay()).toBe(TUE);
  });
});

describe('edge cases', () => {
  const now = at(MON, 8);
  const w = { start: at(MON, 9), end: at(MON, 9, 10) };

  it('short windows only get short tasks', () => {
    const tasks = [task({ id: 'quick', estMinutes: 5 }), task({ id: 'long', estMinutes: 60, importance: 3 })];
    const r = suggest({ window: w, tasks, blocks: [], roles, settings, now });
    expect(r.candidates.map((c) => c.taskId)).toEqual(['quick']);
  });

  it('never suggests locked, blocked, done, inbox or excluded tasks', () => {
    const tasks = [
      task({ id: 'locked', estMinutes: 5 }),
      task({ id: 'blocked', estMinutes: 5, dependsOn: ['dep'] }),
      task({ id: 'dep', estMinutes: 120 }),
      task({ id: 'done', estMinutes: 5, status: 'done' }),
      task({ id: 'inbox', estMinutes: 5, roleId: null }),
      task({ id: 'cancelled-one', estMinutes: 5 }),
      task({ id: 'ok', estMinutes: 5 }),
    ];
    const blocks = [block({ id: 'lb', taskId: 'locked', start: at(TUE, 9), end: at(TUE, 9, 5), locked: true })];
    const r = rankCandidates({ window: w, tasks, blocks, roles, settings, now, exclude: ['cancelled-one'] });
    expect(r.map((c) => c.taskId)).toEqual(['ok']);
  });

  it('merges adjacent free time into one window', () => {
    // Two back-to-back cancellations 9–10 and 10–11 are both gone; 11–12 remains.
    const blocks = [
      block({ id: 'a', start: at(MON, 8), end: at(MON, 9) }),
      block({ id: 'c', start: at(MON, 11), end: at(MON, 12) }),
    ];
    const win = windowAround(blocks, at(MON, 10), at(MON, 11), settings, now)!;
    expect(win.start).toBe(at(MON, 9));
    expect(win.end).toBe(at(MON, 11));
  });

  it('finds the free part of a cancelled block that overlapped another one', () => {
    // Shift 10–13 cancelled, but a locked lecture runs 9–12: the free part starts at 12.
    const blocks = [block({ id: 'lecture', start: at(MON, 9), end: at(MON, 12), locked: true }), block({ id: 'x', start: at(MON, 15), end: at(MON, 16) })];
    const win = windowAround(blocks, at(MON, 10), at(MON, 13), settings, at(MON, 9, 30))!;
    expect(win).toEqual({ start: at(MON, 12), end: at(MON, 15) });
  });

  it('recommends rest when nothing fits', () => {
    const r = suggest({ window: w, tasks: [], blocks: [], roles, settings, now });
    expect(r.recommendRest).toBe(true);
  });

  it('split acceptance trims later blocks instead of deleting them', () => {
    const tasks = [task({ id: 'big', estMinutes: 120 })];
    const blocks = [block({ id: 'later', taskId: 'big', start: at(WED, 9), end: at(WED, 11) })];
    const win = { start: at(MON, 9), end: at(MON, 9, 45) };
    const [c] = rankCandidates({ window: win, tasks, blocks, roles, settings, now });
    const plan = planAccept(win, [c], tasks, blocks, id);
    expect(plan.remove).toEqual([]);
    expect(plan.update[0].end - plan.update[0].start).toBe(75 * MIN);
  });
});
