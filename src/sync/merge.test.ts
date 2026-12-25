import { describe, expect, it } from 'vitest';
import type { Block, Role, Task } from '../domain/types';
import { fromRow, toRow, type Collections } from './mapping';
import { diff, emptySnapshot, merge, snapshot } from './merge';

const role: Role = { id: 'r1', name: 'לימודים', color: '#000', weeklyHoursBudget: 10, goals: [{ id: 'g', title: 'יעד' }], archived: false };
const task = (id: string, p: Partial<Task> = {}): Task => ({
  id,
  roleId: 'r1',
  title: id,
  estMinutes: 30,
  importance: 2,
  status: 'open',
  dependsOn: [],
  postponeCount: 0,
  createdAt: 1_700_000_000_000,
  ...p,
});
const block: Block = { id: 'b1', roleId: 'r1', taskId: 't1', start: 1_700_000_000_000, end: 1_700_003_600_000, locked: false };
const coll = (p: Partial<Collections> = {}): Collections => ({ roles: [role], tasks: [task('t1')], blocks: [block], suggestion_log: [], ...p });

describe('mapping', () => {
  it('round-trips every table', () => {
    const t = task('t1', { deadline: 1_700_100_000_000, notes: 'n', energy: 'high', goalId: 'g', doneAt: 1_700_000_500_000, status: 'done' });
    expect(fromRow.tasks(toRow.tasks(t, 0))).toEqual(t);
    expect(fromRow.roles(toRow.roles(role, 0))).toEqual(role);
    expect(fromRow.blocks(toRow.blocks({ ...block, rest: true, title: 'x' }, 0))).toEqual({ ...block, rest: true, title: 'x' });
  });
});

describe('diff', () => {
  it('finds created, changed and deleted rows', () => {
    const base = snapshot(coll());
    const now = snapshot(coll({ tasks: [task('t1', { title: 'renamed' }), task('t2')], blocks: [] }));
    const d = diff(base, now);
    expect(d.upserts.tasks.sort()).toEqual(['t1', 't2']);
    expect(d.deletes.blocks).toEqual(['b1']);
    expect(d.upserts.roles).toEqual([]);
    expect(d.count).toBe(3);
  });

  it('first sync pushes everything', () => {
    expect(diff(emptySnapshot(), snapshot(coll())).count).toBe(3);
  });
});

describe('merge', () => {
  it('takes server changes for rows untouched here', () => {
    const base = snapshot(coll());
    const remote = coll({ tasks: [task('t1', { title: 'from phone' })] });
    expect(merge(base, coll(), remote).tasks[0].title).toBe('from phone');
  });

  it('keeps local unpushed edits, creations and deletions', () => {
    const base = snapshot(coll({ tasks: [task('t1'), task('t3')] }));
    const local = coll({ tasks: [task('t1', { title: 'mine' }), task('t2')] }); // t3 deleted here
    const remote = coll({ tasks: [task('t1', { title: 'theirs' }), task('t3'), task('t4')] });
    const m = merge(base, local, remote);
    expect(m.tasks.map((t) => [t.id, t.title])).toEqual([
      ['t1', 'mine'],
      ['t4', 't4'],
      ['t2', 't2'],
    ]);
  });

  it('applies deletions made elsewhere', () => {
    const base = snapshot(coll());
    const m = merge(base, coll(), coll({ blocks: [] }));
    expect(m.blocks).toEqual([]);
  });
});
