/**
 * Rescheduling engine. Pure functions only: no React, no storage, no clock.
 * Everything takes `now` explicitly so it can be tested deterministically.
 */
import type { Block, Role, Settings, Task } from '../domain/types';
import { HOUR, MIN, addDays, atMinutes, fmtDuration, overlaps, relDay, startOfDay } from '../domain/time';

export const WEIGHTS = { urgency: 0.4, importance: 0.35, fit: 0.25 };
/** Below this top score the engine recommends keeping the time free. */
export const REST_THRESHOLD = 0.35;
export const SHORT_WINDOW = 15;
export const MIN_SPLIT_TASK = 30;
export const MIN_SPLIT_WINDOW = 25;

export interface Window {
  start: number;
  end: number;
}

export interface Candidate {
  taskId: string;
  minutes: number;
  split: boolean;
  score: number;
  reason: string;
  /** The task's existing future blocks that would be pulled into this window. */
  movedFromBlockIds: string[];
  movedFromStart?: number;
}

export interface SuggestResult {
  window: Window;
  candidates: Candidate[];
  recommendRest: boolean;
  restReason?: string;
  /** Candidates still available after these (for "another suggestion"). */
  hasMore: boolean;
}

export const windowMinutes = (w: Window) => Math.round((w.end - w.start) / MIN);
const blockMinutes = (b: Block) => (b.end - b.start) / MIN;

/* ------------------------------------------------------------------ */
/* Calendar helpers                                                    */
/* ------------------------------------------------------------------ */

export function dayLoadMinutes(blocks: Block[], day: number): number {
  const s = startOfDay(day);
  const e = addDays(s, 1);
  return blocks
    .filter((b) => !b.rest && overlaps(b.start, b.end, s, e))
    .reduce((sum, b) => sum + (Math.min(b.end, e) - Math.max(b.start, s)) / MIN, 0);
}

/** Ids of blocks that overlap another block. */
export function findConflicts(blocks: Block[]): Set<string> {
  const out = new Set<string>();
  const sorted = [...blocks].filter((b) => !b.rest).sort((a, b) => a.start - b.start);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j].start < sorted[i].end; j++) {
      out.add(sorted[i].id);
      out.add(sorted[j].id);
    }
  }
  return out;
}

/** Free gaps inside working hours of one day, never before `now`. */
export function freeGaps(blocks: Block[], day: number, settings: Settings, now: number): Window[] {
  const dayFrom = Math.max(atMinutes(day, settings.dayStart), now);
  const dayTo = atMinutes(day, settings.dayEnd);
  if (dayFrom >= dayTo) return [];
  const busy = blocks
    .filter((b) => !b.rest && overlaps(b.start, b.end, dayFrom, dayTo))
    .sort((a, b) => a.start - b.start);
  const gaps: Window[] = [];
  let cursor = dayFrom;
  for (const b of busy) {
    if (b.start > cursor) gaps.push({ start: cursor, end: b.start });
    cursor = Math.max(cursor, b.end);
  }
  if (cursor < dayTo) gaps.push({ start: cursor, end: dayTo });
  return gaps;
}

/**
 * The free window that contains [start, end) once a block is gone.
 * Adjacent free time (e.g. two neighbouring cancellations) is merged in,
 * bounded by working hours and by `now`.
 */
export function windowAround(
  blocks: Block[],
  start: number,
  end: number,
  settings: Settings,
  now: number,
): Window | null {
  const from = Math.max(start, now);
  if (from >= end) return null;
  // The first free gap that overlaps the freed time; part of it may still be
  // covered by another block (e.g. a shift that overlapped a lecture).
  const hit = freeGaps(blocks, start, settings, now).find((g) => g.start < end && g.end > from && windowMinutes(g) >= 5);
  return hit ?? null;
}

/* ------------------------------------------------------------------ */
/* Scoring                                                             */
/* ------------------------------------------------------------------ */

export function isAvailable(task: Task, tasks: Task[]): boolean {
  if (task.status !== 'open' || task.roleId === null) return false;
  return task.dependsOn.every((id) => {
    const dep = tasks.find((t) => t.id === id);
    return !dep || dep.status !== 'open';
  });
}

/** Minutes of work left that are not already on the calendar before `before`. */
export function minutesNeeded(task: Task, blocks: Block[], before: number): number {
  const done = blocks
    .filter((b) => b.taskId === task.id && b.end <= before)
    .reduce((s, b) => s + blockMinutes(b), 0);
  return Math.max(5, task.estMinutes - done);
}

export function urgency(task: Task, now: number): number {
  if (!task.deadline) return 0.1;
  const hours = (task.deadline - now) / HOUR;
  if (hours <= 0) return 1;
  return 1 / (1 + hours / 24);
}

export function importanceScore(task: Task): number {
  return ((task.importance - 1) / 2) * 0.8 + (task.goalId ? 0.2 : 0);
}

interface Scored {
  score: number;
  parts: { urgency: number; importance: number; fit: number };
}

export function scoreTask(task: Task, needMinutes: number, windowMin: number, now: number): Scored & { fits: boolean; split: boolean } {
  const fits = needMinutes <= windowMin;
  const split = !fits && needMinutes >= MIN_SPLIT_TASK && windowMin >= MIN_SPLIT_WINDOW;
  const fit = fits ? needMinutes / windowMin : split ? 0.5 : 0;
  const parts = { urgency: urgency(task, now), importance: importanceScore(task), fit };
  const score =
    WEIGHTS.urgency * parts.urgency + WEIGHTS.importance * parts.importance + WEIGHTS.fit * parts.fit;
  return { score, parts, fits, split };
}

function explain(
  task: Task,
  s: Scored,
  minutes: number,
  windowMin: number,
  split: boolean,
  roles: Role[],
  now: number,
  movedFromStart?: number,
): string {
  const bits: string[] = [];
  const weighted = {
    urgency: s.parts.urgency * WEIGHTS.urgency,
    importance: s.parts.importance * WEIGHTS.importance,
    fit: s.parts.fit * WEIGHTS.fit,
  };
  const order = (Object.keys(weighted) as (keyof typeof weighted)[]).sort((a, b) => weighted[b] - weighted[a]);
  // A deadline within a week is always worth saying.
  const soon = task.deadline !== undefined && task.deadline - now < 7 * 24 * HOUR;
  if (soon) order.splice(order.indexOf('urgency'), 1), order.unshift('urgency');
  for (const k of order) {
    if (bits.length === 2) break;
    if (k === 'urgency' && task.deadline) {
      bits.push(task.deadline <= now ? 'הדדליין כבר עבר' : `הדדליין ${relDay(task.deadline, now)}`);
    } else if (k === 'importance' && task.importance >= 2) {
      const goal = roles.flatMap((r) => r.goals).find((g) => g.id === task.goalId);
      bits.push(goal ? `קידום היעד "${goal.title}"` : task.importance === 3 ? 'חשיבות גבוהה' : 'חשובה');
    } else if (k === 'fit') {
      if (split) bits.push(`${fmtDuration(minutes)} מתוך ${fmtDuration(task.estMinutes)}`);
      else if (minutes / windowMin >= 0.85) bits.push(`נכנסת בדיוק ב${fmtDuration(windowMin)}`);
      else bits.push(`לוקחת ${fmtDuration(minutes)}`);
    }
  }
  if (movedFromStart) bits.push(`מקדים מ${relDay(movedFromStart, now)}`);
  return bits.join(', ');
}

/* ------------------------------------------------------------------ */
/* Suggestions                                                         */
/* ------------------------------------------------------------------ */

export interface SuggestInput {
  window: Window;
  tasks: Task[];
  blocks: Block[];
  roles: Role[];
  settings: Settings;
  now: number;
  /** Tasks never to suggest (the cancelled one, ones already shown). */
  exclude?: string[];
  limit?: number;
  /** The user asked for more options: don't push rest just for low scores. */
  browsing?: boolean;
}

export function rankCandidates(input: SuggestInput): Candidate[] {
  const { window, tasks, blocks, roles, now } = input;
  const exclude = new Set(input.exclude ?? []);
  const winMin = windowMinutes(window);
  const lockedTaskIds = new Set(blocks.filter((b) => b.locked && b.taskId).map((b) => b.taskId!));

  const out: Candidate[] = [];
  for (const task of tasks) {
    if (exclude.has(task.id) || lockedTaskIds.has(task.id) || !isAvailable(task, tasks)) continue;
    const taskBlocks = blocks.filter((b) => b.taskId === task.id);
    // Already scheduled inside or overlapping this window: nothing to do.
    if (taskBlocks.some((b) => overlaps(b.start, b.end, window.start, window.end))) continue;
    // Scheduled earlier today/ahead of the window and not yet past: leave it be.
    if (taskBlocks.some((b) => b.end > now && b.start < window.start)) continue;

    const need = minutesNeeded(task, blocks, window.start);
    if (winMin < SHORT_WINDOW && need > SHORT_WINDOW) continue;
    const s = scoreTask(task, need, winMin, now);
    if (!s.fits && !s.split) continue;

    const minutes = s.fits ? need : Math.floor(winMin / 5) * 5;
    const future = taskBlocks.filter((b) => b.start >= window.end).sort((a, b) => a.start - b.start);
    const movedFromStart = future[0]?.start;
    out.push({
      taskId: task.id,
      minutes,
      split: !s.fits,
      score: Math.round(s.score * 1000) / 1000,
      reason: explain(task, s, minutes, winMin, !s.fits, roles, now, movedFromStart),
      movedFromBlockIds: future.map((b) => b.id),
      movedFromStart,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function suggest(input: SuggestInput): SuggestResult {
  const limit = input.limit ?? 3;
  const ranked = rankCandidates(input);
  const candidates = ranked.slice(0, limit);
  const load = dayLoadMinutes(input.blocks, input.window.start) / 60;
  let restReason: string | undefined;
  if (candidates.length === 0) restReason = 'אין משימה פתוחה שמתאימה לחלון הזה';
  else if (load >= input.settings.dailyLoadHours) restReason = `היום כבר מתוכננות ${Math.round(load)} שעות`;
  else if (!input.browsing && candidates[0].score < REST_THRESHOLD) restReason = 'אין משימה דחופה; אפשר לנוח';
  return {
    window: input.window,
    candidates,
    recommendRest: restReason !== undefined,
    restReason,
    hasMore: ranked.length > limit,
  };
}

/**
 * The blocks to add and remove when the user accepts candidates.
 * Chosen candidates are placed back to back from the window's start.
 * A task pulled forward in full loses its later blocks; a split task keeps
 * them, shortened by the minutes done now.
 */
export function planAccept(
  window: Window,
  chosen: Candidate[],
  tasks: Task[],
  blocks: Block[],
  makeId: () => string,
): { add: Block[]; remove: string[]; update: Block[] } {
  const add: Block[] = [];
  const remove: string[] = [];
  const update: Block[] = [];
  let cursor = window.start;
  for (const c of chosen) {
    const task = tasks.find((t) => t.id === c.taskId);
    if (!task) continue;
    const end = Math.min(cursor + c.minutes * MIN, window.end);
    if (end <= cursor) break;
    add.push({ id: makeId(), roleId: task.roleId, taskId: task.id, start: cursor, end, locked: false });
    if (!c.split) {
      remove.push(...c.movedFromBlockIds);
    } else {
      // Trim later blocks by the minutes covered now, starting from the last one.
      let left = (end - cursor) / MIN;
      const later = blocks.filter((b) => c.movedFromBlockIds.includes(b.id)).sort((a, b) => b.start - a.start);
      for (const b of later) {
        if (left <= 0) break;
        const len = blockMinutes(b);
        if (len <= left) {
          remove.push(b.id);
          left -= len;
        } else {
          update.push({ ...b, end: b.end - left * MIN });
          left = 0;
        }
      }
    }
    cursor = end;
  }
  return { add, remove, update };
}

/**
 * First free slot for a postponed task: from `after`, inside working hours,
 * skipping days already over the daily load, before the deadline if possible.
 */
export function findNewSlot(
  task: Task,
  minutes: number,
  blocks: Block[],
  settings: Settings,
  after: number,
  horizonDays = 14,
): Window | null {
  const lastDay = task.deadline ? Math.min(task.deadline, addDays(after, horizonDays)) : addDays(after, horizonDays);
  for (let day = startOfDay(after); day <= lastDay; day = addDays(day, 1)) {
    if (dayLoadMinutes(blocks, day) + minutes > settings.dailyLoadHours * 60) continue;
    for (const g of freeGaps(blocks, day, settings, after)) {
      const end = g.start + minutes * MIN;
      if (end <= g.end && (!task.deadline || end <= task.deadline)) return { start: g.start, end };
    }
  }
  return null;
}

/** "What now" list: available tasks ranked for the time until the next block. */
export function whatNow(
  tasks: Task[],
  blocks: Block[],
  settings: Settings,
  now: number,
): { taskId: string; score: number }[] {
  const next = blocks.filter((b) => !b.rest && b.start > now).sort((a, b) => a.start - b.start)[0];
  const dayEnd = atMinutes(now, settings.dayEnd);
  const winMin = Math.max(30, ((next ? Math.min(next.start, dayEnd) : dayEnd) - now) / MIN);
  return tasks
    .filter((t) => isAvailable(t, tasks))
    .map((t) => ({ taskId: t.id, score: scoreTask(t, Math.min(t.estMinutes, winMin), winMin, now).score }))
    .sort((a, b) => b.score - a.score);
}
