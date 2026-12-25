import { describe, expect, it } from 'vitest';
import { parseQuickAdd, suggestRole } from './quickAdd';
import type { Role } from './types';

const now = new Date(2027, 0, 3, 9).getTime(); // Sunday

describe('parseQuickAdd', () => {
  it('reads duration, day and importance', () => {
    const p = parseQuickAdd('הגשת תרגיל 3 עד יום חמישי שעתיים !', now);
    expect(p.title).toBe('הגשת תרגיל 3');
    expect(p.estMinutes).toBe(120);
    expect(p.importance).toBe(3);
    expect(new Date(p.deadline!).getDay()).toBe(4);
  });

  it('reads minutes and tomorrow', () => {
    const p = parseQuickAdd('מייל ללקוח 15 דק׳ מחר', now);
    expect(p).toMatchObject({ title: 'מייל ללקוח', estMinutes: 15 });
    expect(new Date(p.deadline!).getDate()).toBe(4);
  });

  it('reads a role hint and a date', () => {
    const p = parseQuickAdd('אסיפת הורים 12/1 #בית', now);
    expect(p.roleHint).toBe('בית');
    expect(new Date(p.deadline!).getMonth()).toBe(0);
    expect(new Date(p.deadline!).getDate()).toBe(12);
    expect(p.title).toBe('אסיפת הורים');
  });

  it('leaves plain text alone', () => {
    expect(parseQuickAdd('לקנות חלב', now)).toEqual({ title: 'לקנות חלב' });
  });
});

describe('suggestRole', () => {
  const roles: Role[] = [
    { id: 's', name: 'לימודים', color: '', weeklyHoursBudget: 0, goals: [], archived: false },
    { id: 'w', name: 'עבודה', color: '', weeklyHoursBudget: 0, goals: [], archived: false },
    { id: 'p', name: 'הורות', color: '', weeklyHoursBudget: 0, goals: [], archived: false },
  ];
  it('matches keywords', () => {
    expect(suggestRole('סיכום מאמר לקורס', roles, [])?.id).toBe('s');
    expect(suggestRole('תור לרופא לילד', roles, [])?.id).toBe('p');
    expect(suggestRole('לענות למייל של לקוח', roles, [])?.id).toBe('w');
  });
  it('learns from history', () => {
    const hist = [{ id: '1', roleId: 'w', title: 'עדכון אקסל מלאי', estMinutes: 30, importance: 2 as const, status: 'done' as const, dependsOn: [], postponeCount: 0, createdAt: 0 }];
    expect(suggestRole('אקסל חודשי', roles, hist)?.id).toBe('w');
  });
});
