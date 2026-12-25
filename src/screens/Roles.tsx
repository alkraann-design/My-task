import { useState } from 'react';
import type { Role, Task } from '../domain/types';
import { MIN, addDays, fmtDuration, startOfWeek, uid } from '../domain/time';
import { newTask, useStore } from '../store';
import { ROLE_COLORS, makeRole } from '../seed';
import { Modal, TaskRow, useNow } from '../components/common';
import { TaskEditor } from '../components/TaskEditor';

export function Roles() {
  const s = useStore();
  const now = useNow();
  const [edit, setEdit] = useState<Role | null>(null);
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const roles = s.roles.filter((r) => !r.archived);
  const wk = startOfWeek(now);
  const wkEnd = addDays(wk, 7);

  const hoursThisWeek = (roleId: string) =>
    s.blocks
      .filter((b) => b.roleId === roleId && !b.rest && b.start >= wk && b.start < wkEnd)
      .reduce((a, b) => a + (b.end - b.start) / MIN, 0) / 60;

  return (
    <div className="page">
      <div className="topbar">
        <h1>התפקידים שלי</h1>
        <button className="btn primary" onClick={() => setEdit(makeRole('', 5, s.roles.length))}>+ תפקיד</button>
      </div>

      {roles.length === 0 && <p className="empty">עוד אין תפקידים. הוסיפי את הראשון.</p>}

      {roles.map((r) => {
        const h = hoursThisWeek(r.id);
        const pct = r.weeklyHoursBudget ? h / r.weeklyHoursBudget : 0;
        const open = s.tasks.filter((t) => t.roleId === r.id && t.status === 'open');
        const isOpen = expanded === r.id;
        return (
          <section key={r.id} className="card stack" style={{ borderInlineStart: `6px solid ${r.color}` }}>
            <div className="row spread">
              <h2>{r.name}</h2>
              <div className="row">
                <button className="btn sm" onClick={() => s.setFocus({ roleId: r.id, startedAt: Date.now() })}>פוקוס</button>
                <button className="icon-btn" onClick={() => setEdit(r)} aria-label={`עריכת ${r.name}`}>✎</button>
              </div>
            </div>
            <div>
              <div className="row spread small">
                <span>השבוע: {fmtDuration(h * 60)} מתוך {r.weeklyHoursBudget} שעות</span>
                <span className={pct > 1.1 ? 'pill danger' : pct < 0.5 ? 'pill warn' : 'pill'}>
                  {pct > 1.1 ? 'מעל התקציב' : pct < 0.5 ? 'מקבל מעט זמן' : 'מאוזן'}
                </span>
              </div>
              <div className="meter" style={{ marginTop: 6 }} role="img" aria-label={`${Math.round(pct * 100)} אחוז מהתקציב`}>
                <span style={{ width: `${Math.min(100, pct * 100)}%`, background: r.color }} />
              </div>
            </div>
            {r.goals.length > 0 && (
              <div>
                <div className="small muted">יעדים</div>
                <ul style={{ margin: '4px 0 0', paddingInlineStart: 20 }}>
                  {r.goals.map((g) => {
                    const n = open.filter((t) => t.goalId === g.id).length;
                    return (
                      <li key={g.id}>
                        {g.title} {n > 0 && <span className="muted small">({n} משימות פתוחות)</span>}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setExpanded(isOpen ? null : r.id)} aria-expanded={isOpen}>
              {isOpen ? '▾' : '▸'} {open.length} משימות פתוחות
            </button>
            {isOpen && (
              <div>
                {open.map((t) => (
                  <TaskRow key={t.id} task={t} now={now} onOpen={() => setOpenTask(t)} />
                ))}
                <button
                  className="btn sm"
                  onClick={() => setOpenTask(newTask({ title: '', roleId: r.id }))}
                >
                  + משימה ל{r.name}
                </button>
              </div>
            )}
          </section>
        );
      })}

      {edit && <RoleEditor role={edit} onClose={() => setEdit(null)} />}
      {openTask && <TaskEditor task={openTask} onClose={() => setOpenTask(null)} />}
    </div>
  );
}

function RoleEditor({ role, onClose }: { role: Role; onClose: () => void }) {
  const { saveRole, deleteRole, roles } = useStore();
  const [r, setR] = useState(role);
  const [goal, setGoal] = useState('');
  const exists = roles.some((x) => x.id === role.id);
  const addGoal = () => {
    if (!goal.trim()) return;
    setR({ ...r, goals: [...r.goals, { id: uid(), title: goal.trim() }] });
    setGoal('');
  };
  return (
    <Modal title={exists ? `עריכת ${role.name}` : 'תפקיד חדש'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!r.name.trim()) return;
          saveRole({ ...r, name: r.name.trim() });
          onClose();
        }}
      >
        <label className="field">
          <span>שם</span>
          <input type="text" value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} placeholder="לימודים, עבודה, בית…" required />
        </label>
        <div className="field">
          <span className="small muted" style={{ fontWeight: 500 }}>צבע</span>
          <div className="row wrap" role="radiogroup" aria-label="צבע">
            {ROLE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={r.color === c}
                aria-label={c}
                onClick={() => setR({ ...r, color: c })}
                style={{ width: 32, height: 32, borderRadius: '50%', background: c, border: r.color === c ? '3px solid var(--ink)' : '3px solid transparent', cursor: 'pointer' }}
              />
            ))}
          </div>
        </div>
        <label className="field">
          <span>תקציב שעות שבועי</span>
          <input type="number" min={0} max={100} value={r.weeklyHoursBudget} onChange={(e) => setR({ ...r, weeklyHoursBudget: Number(e.target.value) })} />
        </label>
        <div className="field">
          <span className="small muted" style={{ fontWeight: 500 }}>יעדים</span>
          {r.goals.map((g) => (
            <div key={g.id} className="row">
              <span className="grow">{g.title}</span>
              <button type="button" className="icon-btn" onClick={() => setR({ ...r, goals: r.goals.filter((x) => x.id !== g.id) })} aria-label={`הסרת היעד ${g.title}`}>✕</button>
            </div>
          ))}
          <div className="row">
            <input type="text" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="יעד חדש" onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addGoal())} />
            <button type="button" className="btn sm" onClick={addGoal}>הוספה</button>
          </div>
        </div>
        <div className="row spread">
          <button className="btn primary" type="submit">שמירה</button>
          {exists && (
            <button
              type="button"
              className="btn danger ghost"
              onClick={() => {
                deleteRole(r.id);
                onClose();
              }}
            >
              הסרת התפקיד
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
