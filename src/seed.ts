import type { Block, Role, Task } from './domain/types';
import { addDays, atMinutes, startOfDay, uid } from './domain/time';

/** Colour-blind-safe set with readable white text on each. */
export const ROLE_COLORS = ['#4f46e5', '#0f766e', '#be185d', '#b45309', '#7c3aed', '#0369a1', '#4d7c0f', '#b91c1c'];

export const PRESET_ROLES: { name: string; hours: number }[] = [
  { name: 'לימודים', hours: 20 },
  { name: 'עבודה', hours: 16 },
  { name: 'בית', hours: 6 },
  { name: 'הורות', hours: 14 },
  { name: 'התנדבות', hours: 4 },
  { name: 'אימון', hours: 6 },
  { name: 'אישי', hours: 5 },
];

export function makeRole(name: string, hours: number, i: number): Role {
  return { id: uid(), name, color: ROLE_COLORS[i % ROLE_COLORS.length], weeklyHoursBudget: hours, goals: [], archived: false };
}

/** Demo week for "Noa": student, shift worker and volunteer. */
export function demoData(now: number): { roles: Role[]; tasks: Task[]; blocks: Block[] } {
  const study = makeRole('לימודים', 20, 0);
  const work = makeRole('עבודה', 16, 1);
  const vol = makeRole('התנדבות', 4, 2);
  const me = makeRole('אישי', 5, 3);
  study.goals = [{ id: uid(), title: 'סיום סמסטר בממוצע 85' }];
  vol.goals = [{ id: uid(), title: 'הכנת ערב גיוס תרומות' }];
  const today = startOfDay(now);
  const d = (n: number, h: number, m = 0) => atMinutes(addDays(today, n), h * 60 + m);
  const eod = (n: number) => d(n, 23, 59);

  const t = (p: Partial<Task> & { title: string; roleId: string | null }): Task => ({
    id: uid(),
    estMinutes: 30,
    importance: 2,
    status: 'open',
    dependsOn: [],
    postponeCount: 0,
    createdAt: now,
    ...p,
  });

  const project = t({ title: 'פרויקט גמר בסטטיסטיקה', roleId: study.id, estMinutes: 180, importance: 3, deadline: eod(3), goalId: study.goals[0].id });
  const summary = t({ title: 'סיכום מאמר לקורס פסיכולוגיה', roleId: study.id, estMinutes: 60, deadline: eod(5) });
  const exercise = t({ title: 'תרגיל 4 באלגברה', roleId: study.id, estMinutes: 90, deadline: eod(2) });
  const sources = t({ title: 'איסוף מקורות לפרויקט', roleId: study.id, estMinutes: 45, importance: 2 });
  const posters = t({ title: 'עיצוב פוסטר לערב ההתרמה', roleId: vol.id, estMinutes: 60, goalId: vol.goals[0].id, deadline: eod(6) });
  const calls = t({ title: 'שיחות טלפון למתנדבים', roleId: vol.id, estMinutes: 30 });
  const swap = t({ title: 'לבקש החלפת משמרת לשבוע הבא', roleId: work.id, estMinutes: 10, deadline: eod(1) });
  const payslip = t({ title: 'לבדוק תלוש משכורת', roleId: work.id, estMinutes: 15, importance: 1 });
  const gym = t({ title: 'חדר כושר', roleId: me.id, estMinutes: 60, importance: 1 });
  const mom = t({ title: 'להתקשר לסבתא', roleId: me.id, estMinutes: 20 });
  calls.dependsOn = [posters.id];
  const inbox1 = t({ title: 'להחזיר ספר לספרייה', roleId: null, estMinutes: 15 });
  const inbox2 = t({ title: 'מייל למרצה על הארכה', roleId: null, estMinutes: 10 });

  const b = (p: Omit<Block, 'id' | 'locked'> & { locked?: boolean }): Block => ({ id: uid(), locked: false, ...p });
  const blocks: Block[] = [];
  // Fill the whole current week and the next one, from Sunday.
  const back = new Date(today).getDay();
  for (let n = -back; n < 14 - back; n++) {
    const dow = new Date(addDays(today, n)).getDay();
    if (dow >= 0 && dow <= 3) blocks.push(b({ roleId: study.id, title: 'הרצאות', start: d(n, 9), end: d(n, 12), locked: true }));
    if (dow === 1 || dow === 3 || dow === 5) blocks.push(b({ roleId: work.id, title: 'משמרת בקפה', start: d(n, 15), end: d(n, 19) }));
    if (dow === 2) blocks.push(b({ roleId: vol.id, title: 'חונכות', start: d(n, 17), end: d(n, 18, 30), locked: true }));
  }
  // Today: a shift in the near future that can be cancelled for the demo.
  const h = new Date(now).getHours();
  // After the morning lectures, so cancelling it frees a clear window.
  const shiftStart = Math.min(Math.max(h + 1, 13), 19);
  blocks.push(b({ roleId: work.id, title: 'משמרת (אפשר לבטל לניסוי)', start: d(0, shiftStart), end: d(0, shiftStart + 3) }));
  blocks.push(b({ roleId: study.id, taskId: project.id, start: d(2, 19), end: d(2, 22) }));
  blocks.push(b({ roleId: vol.id, taskId: posters.id, start: d(4, 20), end: d(4, 21) }));

  return {
    roles: [study, work, vol, me],
    tasks: [project, summary, exercise, sources, posters, calls, swap, payslip, gym, mom, inbox1, inbox2],
    blocks,
  };
}
