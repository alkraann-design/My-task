/**
 * Parses a one-line Hebrew task: "הגשת תרגיל 3 מחר שעתיים !"
 * Recognises duration, deadline day, importance (!) and #role.
 */
import type { Importance, Role, Task } from './types';
import { addDays, startOfDay } from './time';

export interface Parsed {
  title: string;
  estMinutes?: number;
  deadline?: number;
  importance?: Importance;
  roleHint?: string;
}

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

export function parseQuickAdd(input: string, now: number): Parsed {
  let s = ` ${input.trim()} `;
  const out: Parsed = { title: '' };
  const take = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    const m = s.match(re);
    if (m) {
      fn(m);
      s = s.replace(m[0], ' ');
    }
  };

  take(/\s#(\S+)/, (m) => (out.roleHint = m[1]));
  take(/\s!{1,3}(?=\s)/, () => (out.importance = 3));
  take(/\s(\d+(?:\.\d+)?)\s*(?:דקות|דק['׳]?|ד['׳])(?=\s)/, (m) => (out.estMinutes = Math.round(Number(m[1]))));
  take(/\s(\d+(?:\.\d+)?)\s*(?:שעות|שעה|ש['׳])(?=\s)/, (m) => (out.estMinutes = Math.round(Number(m[1]) * 60)));
  take(/\sשעתיים(?=\s)/, () => (out.estMinutes = 120));
  take(/\sחצי שעה(?=\s)/, () => (out.estMinutes = 30));
  take(/\sרבע שעה(?=\s)/, () => (out.estMinutes = 15));

  const endOf = (t: number) => startOfDay(t) + (23 * 60 + 59) * 60_000;
  take(/\s(?:עד\s)?היום(?=\s)/, () => (out.deadline = endOf(now)));
  take(/\s(?:עד\s)?מחרתיים(?=\s)/, () => (out.deadline = endOf(addDays(now, 2))));
  take(/\s(?:עד\s)?מחר(?=\s)/, () => (out.deadline = endOf(addDays(now, 1))));
  take(/\s(?:עד\s)?(?:ב)?יום\s(ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת)(?=\s)/, (m) => {
    const target = DAYS.indexOf(m[1]);
    let diff = (target - new Date(now).getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    out.deadline = endOf(addDays(now, diff));
  });
  take(/\s(?:עד\s)?(?:ה|ב-?)?(\d{1,2})[./](\d{1,2})(?=\s)/, (m) => {
    const d = new Date(now);
    let t = new Date(d.getFullYear(), Number(m[2]) - 1, Number(m[1])).getTime();
    if (t < startOfDay(now)) t = new Date(d.getFullYear() + 1, Number(m[2]) - 1, Number(m[1])).getTime();
    out.deadline = endOf(t);
  });

  out.title = s.replace(/\s+/g, ' ').trim();
  return out;
}

const KEYWORDS: Record<string, string[]> = {
  לימודים: ['מטלה', 'הגשה', 'מבחן', 'קורס', 'הרצאה', 'תרגיל', 'מאמר', 'סמינר', 'פרויקט', 'בוחן', 'סיכום', 'מרצה', 'תואר'],
  עבודה: ['לקוח', 'משמרת', 'ישיבה', 'דוח', 'דו"ח', 'מייל', 'פגישה', 'מנהל', 'צוות', 'הצעת מחיר', 'חשבונית', 'מצגת'],
  בית: ['קניות', 'כביסה', 'ניקיון', 'סופר', 'תיקון', 'חשבון', 'ארנונה', 'בישול'],
  הורות: ['ילד', 'ילדה', 'גן', 'בית ספר', 'אסיפת הורים', 'רופא', 'חוג', 'איסוף', 'ילדים'],
  התנדבות: ['התנדבות', 'מתנדב', 'עמותה', 'חלוקה'],
  אימון: ['אימון', 'משחק', 'שחקנים', 'קבוצה', 'מאמן'],
  אישי: ['ספורט', 'חדר כושר', 'ריצה', 'יוגה', 'חברים', 'מנוחה'],
};

/**
 * Suggests a role for a title: by #hint, by keyword lists matched to role names,
 * and by words used in tasks previously filed under each role.
 */
export function suggestRole(title: string, roles: Role[], history: Task[], hint?: string): Role | undefined {
  const active = roles.filter((r) => !r.archived);
  if (hint) {
    const h = active.find((r) => r.name.includes(hint) || hint.includes(r.name));
    if (h) return h;
  }
  const words = title.split(/\s+/).filter((w) => w.length > 1);
  let best: { role: Role; score: number } | undefined;
  for (const role of active) {
    let score = 0;
    const list = Object.entries(KEYWORDS).find(([k]) => role.name.includes(k) || k.includes(role.name))?.[1] ?? [];
    for (const kw of list) if (title.includes(kw)) score += 2;
    if (title.includes(role.name)) score += 3;
    for (const t of history) {
      if (t.roleId !== role.id) continue;
      for (const w of words) if (t.title.includes(w)) score += 0.5;
    }
    if (score > 0 && (!best || score > best.score)) best = { role, score };
  }
  return best?.role;
}
