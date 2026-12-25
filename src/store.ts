import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Block, ChangeSet, Role, Settings, SuggestionLog, SuggestionTrigger, Task } from './domain/types';
import { MIN, addDays, startOfDay, uid } from './domain/time';
import { findNewSlot, planAccept, suggest, windowAround, type Candidate, type SuggestResult, type Window } from './scheduler';

export interface Reschedule {
  logId: string;
  trigger: SuggestionTrigger;
  /** What was cancelled/ended, for the headline. */
  subject: string;
  window: Window;
  result: SuggestResult;
  shown: string[];
  excluded: string[];
  /** Never suggested (the cancelled task itself). */
  baseExcluded: string[];
  /** The change that freed the time, so "it wasn't cancelled after all" can restore it. */
  sourceChangeSetId?: string;
  /** For a postponed task: proposed new slot. */
  postponed?: { taskId: string; slot: Window | null };
}

export interface Toast {
  id: string;
  text: string;
  changeSetId?: string;
  undoLabel?: string;
}

interface Data {
  roles: Role[];
  tasks: Task[];
  blocks: Block[];
  settings: Settings;
  changeSets: ChangeSet[];
  suggestionLog: SuggestionLog[];
}

interface UI {
  reschedule: Reschedule | null;
  toast: Toast | null;
  focus: { roleId: string; taskId?: string; startedAt?: number } | null;
}

interface Actions {
  // roles
  saveRole(role: Role): void;
  deleteRole(id: string): void;
  // tasks
  addTask(t: Partial<Task> & { title: string }): Task;
  saveTask(t: Task): void;
  deleteTask(id: string): void;
  completeTask(id: string): void;
  scheduleTask(taskId: string, start?: number): boolean;
  // blocks
  addEvent(b: Omit<Block, 'id'>): void;
  moveBlock(id: string, start: number): void;
  updateBlock(b: Block): void;
  toggleLock(id: string): void;
  deleteBlock(id: string): void;
  // rescheduling
  cancelBlock(id: string, mode: 'cancelled' | 'postponed'): void;
  endEarly(id: string): void;
  anotherSuggestion(): void;
  acceptSuggestion(taskIds: string[], includePostpone: boolean): void;
  keepRest(includePostpone: boolean): void;
  dismissReschedule(): void;
  undo(changeSetId: string): void;
  // misc
  setToast(t: Toast | null): void;
  setFocus(f: UI['focus']): void;
  saveSettings(s: Partial<Settings>): void;
  importData(d: Partial<Data>): void;
  /** Sync: replace synced data, keeping UI state and undo history. */
  replaceData(d: Pick<Data, 'roles' | 'tasks' | 'blocks' | 'suggestionLog'> & { settings?: Partial<Settings> }): void;
  resetAll(): void;
}

export type Store = Data & UI & Actions;

export const DEFAULT_SETTINGS: Settings = {
  dayStart: 7 * 60,
  dayEnd: 23 * 60,
  dailyLoadHours: 10,
  automation: 'suggest',
  autoFocus: false,
  onboarded: false,
};

const initialData: Data = {
  roles: [],
  tasks: [],
  blocks: [],
  settings: DEFAULT_SETTINGS,
  changeSets: [],
  suggestionLog: [],
};

/** Snapshot-and-diff: records the previous version of every task/block a change touched. */
function makeChangeSet(label: string, before: Data, after: Pick<Data, 'tasks' | 'blocks'>): ChangeSet {
  const changed = <T extends { id: string }>(a: T[], b: T[]) => {
    const ids = new Set<string>();
    const am = new Map(a.map((x) => [x.id, x]));
    const bm = new Map(b.map((x) => [x.id, x]));
    for (const [id, x] of am) if (bm.get(id) !== x) ids.add(id);
    for (const id of bm.keys()) if (!am.has(id)) ids.add(id);
    return [...ids];
  };
  const taskIds = changed(before.tasks, after.tasks);
  const blockIds = changed(before.blocks, after.blocks);
  return {
    id: uid(),
    at: Date.now(),
    label,
    before: {
      tasks: before.tasks.filter((t) => taskIds.includes(t.id)),
      blocks: before.blocks.filter((b) => blockIds.includes(b.id)),
    },
    taskIds,
    blockIds,
    reverted: false,
  };
}

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      /** Applies a change to tasks/blocks, records it for undo, and shows a toast. */
      const commit = (label: string, next: Partial<Pick<Data, 'tasks' | 'blocks'>>, extra: Partial<Store> = {}) => {
        const s = get();
        const after = { tasks: next.tasks ?? s.tasks, blocks: next.blocks ?? s.blocks };
        const cs = makeChangeSet(label, s, after);
        set({
          ...after,
          ...extra,
          changeSets: [cs, ...s.changeSets].slice(0, 50),
          toast: { id: uid(), text: label, changeSetId: cs.id },
        });
        return cs;
      };

      const openReschedule = (
        trigger: SuggestionTrigger,
        subject: string,
        blocksAfter: Block[],
        start: number,
        end: number,
        excluded: string[],
        postponedTaskId?: string,
      ) => {
        const s = get();
        const now = Date.now();
        const window = windowAround(blocksAfter, start, end, s.settings, now);
        if (!window) return;
        const result = suggest({ window, tasks: s.tasks, blocks: blocksAfter, roles: s.roles, settings: s.settings, now, exclude: excluded });
        let postponed: Reschedule['postponed'];
        if (postponedTaskId) {
          const task = s.tasks.find((t) => t.id === postponedTaskId)!;
          const minutes = Math.round((end - start) / MIN);
          // Prefer tomorrow onward; fall back to later today if the deadline is close.
          const slot =
            findNewSlot(task, minutes, blocksAfter, s.settings, startOfDay(addDays(start, 1))) ??
            findNewSlot(task, minutes, blocksAfter, s.settings, end);
          postponed = { taskId: postponedTaskId, slot };
        }
        const log: SuggestionLog = {
          id: uid(),
          at: now,
          trigger,
          windowStart: window.start,
          windowEnd: window.end,
          candidateTaskIds: result.candidates.map((c) => c.taskId),
          outcome: 'pending',
          chosenTaskIds: [],
        };
        set({
          suggestionLog: [log, ...s.suggestionLog].slice(0, 500),
          reschedule: {
            logId: log.id,
            trigger,
            subject,
            window,
            result,
            shown: result.candidates.map((c) => c.taskId),
            excluded,
            baseExcluded: excluded,
            sourceChangeSetId: s.changeSets[0]?.id,
            postponed,
          },
        });
      };

      const closeLog = (outcome: SuggestionLog['outcome'], chosen: string[] = []) => {
        const r = get().reschedule;
        if (!r) return;
        set({
          suggestionLog: get().suggestionLog.map((l) => (l.id === r.logId ? { ...l, outcome, chosenTaskIds: chosen } : l)),
          reschedule: null,
        });
      };

      const titleOf = (b: Block) => b.title ?? get().tasks.find((t) => t.id === b.taskId)?.title ?? 'האירוע';

      return {
        ...initialData,
        reschedule: null,
        toast: null,
        focus: null,

        saveRole(role) {
          const roles = get().roles;
          set({ roles: roles.some((r) => r.id === role.id) ? roles.map((r) => (r.id === role.id ? role : r)) : [...roles, role] });
        },
        deleteRole(id) {
          const s = get();
          set({
            roles: s.roles.map((r) => (r.id === id ? { ...r, archived: true } : r)),
          });
        },

        addTask(t) {
          const task = newTask(t);
          set({ tasks: [task, ...get().tasks] });
          return task;
        },
        saveTask(t) {
          const tasks = get().tasks;
          set({ tasks: tasks.some((x) => x.id === t.id) ? tasks.map((x) => (x.id === t.id ? t : x)) : [t, ...tasks] });
        },
        deleteTask(id) {
          const s = get();
          commit('המשימה נמחקה', {
            tasks: s.tasks.filter((t) => t.id !== id),
            blocks: s.blocks.filter((b) => b.taskId !== id),
          });
        },
        completeTask(id) {
          const s = get();
          const now = Date.now();
          const freed = s.blocks.filter((b) => b.taskId === id && b.start > now).sort((a, b) => a.start - b.start);
          // Future blocks of a finished task are no longer needed.
          const blocks = s.blocks.filter((b) => !freed.includes(b));
          const title = s.tasks.find((t) => t.id === id)?.title ?? '';
          commit('סומן כבוצע', {
            tasks: s.tasks.map((t) => (t.id === id ? { ...t, status: 'done', doneAt: now } : t)),
            blocks,
          });
          // Done ahead of plan: the slot it was holding today is free now.
          const first = freed[0];
          if (first && first.start - now < 12 * 3600_000) openReschedule('ended-early', title, blocks, first.start, first.end, [id]);
        },
        scheduleTask(taskId, start) {
          const s = get();
          const task = s.tasks.find((t) => t.id === taskId);
          if (!task) return false;
          const now = Date.now();
          let win: Window | null;
          if (start !== undefined) win = { start, end: start + task.estMinutes * MIN };
          else win = findNewSlot(task, task.estMinutes, s.blocks, s.settings, now) ?? findNewSlot({ ...task, deadline: undefined }, task.estMinutes, s.blocks, s.settings, now);
          if (!win) {
            set({ toast: { id: uid(), text: 'לא נמצא זמן פנוי בשבועיים הקרובים' } });
            return false;
          }
          commit(`שובץ: ${task.title}`, {
            blocks: [...s.blocks, { id: uid(), roleId: task.roleId, taskId, start: win.start, end: win.end, locked: false }],
          });
          return true;
        },

        addEvent(b) {
          const s = get();
          commit(`נוסף: ${b.title ?? 'אירוע'}`, { blocks: [...s.blocks, { ...b, id: uid() }] });
        },
        moveBlock(id, start) {
          const s = get();
          const b = s.blocks.find((x) => x.id === id);
          if (!b || b.locked) return;
          commit('הוזז ביומן', { blocks: s.blocks.map((x) => (x.id === id ? { ...x, start, end: start + (x.end - x.start) } : x)) });
        },
        updateBlock(b) {
          const s = get();
          commit('האירוע עודכן', { blocks: s.blocks.map((x) => (x.id === b.id ? b : x)) });
        },
        toggleLock(id) {
          set({ blocks: get().blocks.map((b) => (b.id === id ? { ...b, locked: !b.locked } : b)) });
        },
        deleteBlock(id) {
          const s = get();
          const b = s.blocks.find((x) => x.id === id);
          if (!b) return;
          const blocks = s.blocks.filter((x) => x.id !== id);
          commit('הוסר מהיומן', { blocks });
          if (!b.rest && b.end > Date.now()) openReschedule('deleted', titleOf(b), blocks, b.start, b.end, b.taskId ? [b.taskId] : []);
        },

        cancelBlock(id, mode) {
          const s = get();
          const b = s.blocks.find((x) => x.id === id);
          if (!b) return;
          const blocks = s.blocks.filter((x) => x.id !== id);
          let tasks = s.tasks;
          if (b.taskId) {
            tasks = s.tasks.map((t) =>
              t.id !== b.taskId ? t : mode === 'cancelled' ? { ...t, status: 'cancelled' } : { ...t, postponeCount: t.postponeCount + 1 },
            );
          }
          const title = titleOf(b);
          commit(mode === 'cancelled' ? `בוטל: ${title}` : `נדחה: ${title}`, { tasks, blocks });
          openReschedule(mode, title, blocks, b.start, b.end, b.taskId ? [b.taskId] : [], mode === 'postponed' ? b.taskId : undefined);
        },

        endEarly(id) {
          const s = get();
          const b = s.blocks.find((x) => x.id === id);
          const now = Date.now();
          if (!b || now >= b.end) return;
          const cutAt = Math.max(b.start, now);
          const blocks = s.blocks.map((x) => (x.id === id ? { ...x, end: cutAt } : x)).filter((x) => x.end > x.start);
          const tasks = b.taskId
            ? s.tasks.map((t) => (t.id === b.taskId ? { ...t, status: 'done' as const, doneAt: now } : t))
            : s.tasks;
          const title = titleOf(b);
          commit(`הסתיים מוקדם: ${title}`, { tasks, blocks });
          openReschedule('ended-early', title, blocks, cutAt, b.end, b.taskId ? [b.taskId] : []);
        },

        anotherSuggestion() {
          const s = get();
          const r = s.reschedule;
          if (!r) return;
          const run = (exclude: string[]) =>
            suggest({ window: r.window, tasks: s.tasks, blocks: s.blocks, roles: s.roles, settings: s.settings, now: Date.now(), exclude, browsing: true });
          let excluded = [...r.excluded, ...r.shown];
          let result = run(excluded);
          // Ran out: start again from the best ones.
          if (result.candidates.length === 0) {
            excluded = r.baseExcluded;
            result = run(excluded);
          }
          set({ reschedule: { ...r, result, shown: result.candidates.map((c) => c.taskId), excluded } });
        },

        acceptSuggestion(taskIds, includePostpone) {
          const s = get();
          const r = s.reschedule;
          if (!r) return;
          const chosen: Candidate[] = taskIds
            .map((id) => r.result.candidates.find((c) => c.taskId === id))
            .filter((c): c is Candidate => !!c);
          const plan = planAccept(r.window, chosen, s.tasks, s.blocks, uid);
          let blocks = s.blocks
            .filter((b) => !plan.remove.includes(b.id))
            .map((b) => plan.update.find((u) => u.id === b.id) ?? b)
            .concat(plan.add);
          if (includePostpone && r.postponed?.slot) {
            const t = s.tasks.find((x) => x.id === r.postponed!.taskId)!;
            blocks = blocks.concat({ id: uid(), roleId: t.roleId, taskId: t.id, start: r.postponed.slot.start, end: r.postponed.slot.end, locked: false });
          }
          const n = chosen.length;
          commit(n ? `הלו"ז עודכן: ${n === 1 ? 'משימה אחת שובצה' : `${n} משימות שובצו`}` : 'הלו"ז עודכן', { blocks });
          closeLog('accepted', taskIds);
        },

        keepRest(includePostpone) {
          const s = get();
          const r = s.reschedule;
          if (!r) return;
          let blocks = s.blocks.concat({ id: uid(), roleId: null, title: 'זמן פנוי', start: r.window.start, end: r.window.end, locked: false, rest: true });
          if (includePostpone && r.postponed?.slot) {
            const t = s.tasks.find((x) => x.id === r.postponed!.taskId)!;
            blocks = blocks.concat({ id: uid(), roleId: t.roleId, taskId: t.id, start: r.postponed.slot.start, end: r.postponed.slot.end, locked: false });
          }
          commit('הזמן נשמר פנוי', { blocks });
          closeLog('rest');
        },

        dismissReschedule() {
          closeLog('dismissed');
        },

        undo(changeSetId) {
          const s = get();
          const cs = s.changeSets.find((c) => c.id === changeSetId);
          if (!cs || cs.reverted) return;
          const restoreTask = new Map(cs.before.tasks.map((t) => [t.id, t]));
          const restoreBlock = new Map(cs.before.blocks.map((b) => [b.id, b]));
          const tasks = s.tasks
            .filter((t) => !cs.taskIds.includes(t.id) || restoreTask.has(t.id))
            .map((t) => restoreTask.get(t.id) ?? t);
          for (const t of cs.before.tasks) if (!tasks.some((x) => x.id === t.id)) tasks.push(t);
          const blocks = s.blocks
            .filter((b) => !cs.blockIds.includes(b.id) || restoreBlock.has(b.id))
            .map((b) => restoreBlock.get(b.id) ?? b);
          for (const b of cs.before.blocks) if (!blocks.some((x) => x.id === b.id)) blocks.push(b);
          const changeSets = s.changeSets.map((c) => (c.id === changeSetId ? { ...c, reverted: true } : c));
          // Offer to step back once more (e.g. undo the cancellation that led to this).
          const prev = changeSets.find((c) => !c.reverted && c.at <= cs.at && cs.at - c.at < 15 * 60_000);
          set({
            tasks,
            blocks,
            reschedule: null,
            changeSets,
            toast: prev
              ? { id: uid(), text: 'הפעולה בוטלה', changeSetId: prev.id, undoLabel: `לבטל גם: ${prev.label}` }
              : { id: uid(), text: 'הפעולה בוטלה, הלו"ז שוחזר' },
          });
        },

        setToast(t) {
          set({ toast: t });
        },
        setFocus(f) {
          set({ focus: f });
        },
        saveSettings(p) {
          set({ settings: { ...get().settings, ...p } });
        },
        importData(d) {
          set({ ...initialData, ...d, settings: { ...DEFAULT_SETTINGS, ...d.settings } });
        },
        replaceData(d) {
          set({
            roles: d.roles,
            tasks: d.tasks,
            blocks: d.blocks,
            suggestionLog: d.suggestionLog,
            settings: d.settings ? { ...DEFAULT_SETTINGS, ...d.settings } : get().settings,
          });
        },
        resetAll() {
          set({ ...initialData, reschedule: null, toast: null, focus: null });
        },
      };
    },
    {
      name: 'roles-tasks-v1',
      partialize: (s) => ({
        roles: s.roles,
        tasks: s.tasks,
        blocks: s.blocks,
        settings: s.settings,
        changeSets: s.changeSets,
        suggestionLog: s.suggestionLog,
      }),
    },
  ),
);

export function newTask(t: Partial<Task> & { title: string }): Task {
  return {
    id: uid(),
    roleId: null,
    estMinutes: 30,
    importance: 2,
    status: 'open',
    dependsOn: [],
    postponeCount: 0,
    createdAt: Date.now(),
    ...t,
  };
}

export const roleById = (roles: Role[], id: string | null | undefined) => roles.find((r) => r.id === id);
