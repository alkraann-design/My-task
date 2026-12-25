import { useState } from 'react';
import type { Energy, Importance, Task } from '../domain/types';
import { useStore } from '../store';
import { Modal, fromLocalInput, toLocalInput } from './common';

const DURATIONS = [5, 10, 15, 30, 45, 60, 90, 120, 180];

export function TaskEditor({ task, onClose }: { task: Task; onClose: () => void }) {
  const { roles, tasks, saveTask, deleteTask, scheduleTask } = useStore();
  const [t, setT] = useState<Task>(task);
  const set = <K extends keyof Task>(k: K, v: Task[K]) => setT((x) => ({ ...x, [k]: v }));
  const activeRoles = roles.filter((r) => !r.archived);
  const goals = roles.find((r) => r.id === t.roleId)?.goals ?? [];
  const others = tasks.filter((x) => x.id !== t.id && x.status === 'open');

  const save = () => {
    if (!t.title.trim()) return;
    saveTask({ ...t, title: t.title.trim() });
    onClose();
  };

  return (
    <Modal title="עריכת משימה" onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label className="field">
          <span>כותרת</span>
          <input type="text" value={t.title} onChange={(e) => set('title', e.target.value)} required />
        </label>

        <div className="field">
          <span className="muted small" style={{ fontWeight: 500 }}>תפקיד</span>
          <div className="row wrap" role="radiogroup" aria-label="תפקיד">
            {activeRoles.map((r) => (
              <button
                type="button"
                key={r.id}
                className={`chip ${t.roleId === r.id ? 'on' : ''}`}
                role="radio"
                aria-checked={t.roleId === r.id}
                onClick={() => setT((x) => ({ ...x, roleId: r.id, goalId: undefined }))}
              >
                <span className="dot" style={{ background: r.color }} />
                {r.name}
              </button>
            ))}
          </div>
        </div>

        <div className="grid2">
          <label className="field">
            <span>משך משוער</span>
            <select value={t.estMinutes} onChange={(e) => set('estMinutes', Number(e.target.value))}>
              {[...new Set([...DURATIONS, t.estMinutes])].sort((a, b) => a - b).map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} דק'` : `${m / 60} ש'`}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>דדליין</span>
            <input type="datetime-local" value={toLocalInput(t.deadline)} onChange={(e) => set('deadline', fromLocalInput(e.target.value))} />
          </label>
          <label className="field">
            <span>חשיבות</span>
            <select value={t.importance} onChange={(e) => set('importance', Number(e.target.value) as Importance)}>
              <option value={1}>נמוכה</option>
              <option value={2}>רגילה</option>
              <option value={3}>גבוהה</option>
            </select>
          </label>
          <label className="field">
            <span>יעד</span>
            <select value={t.goalId ?? ''} onChange={(e) => set('goalId', e.target.value || undefined)} disabled={!goals.length}>
              <option value="">{goals.length ? 'ללא' : 'אין יעדים לתפקיד'}</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>{g.title}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>הקשר (מקום / מכשיר)</span>
            <input type="text" value={t.context ?? ''} onChange={(e) => set('context', e.target.value || undefined)} placeholder="מחשב, בבית, בדרך…" />
          </label>
          <label className="field">
            <span>רמת אנרגיה</span>
            <select value={t.energy ?? ''} onChange={(e) => set('energy', (e.target.value || undefined) as Energy | undefined)}>
              <option value="">לא צוין</option>
              <option value="high">ריכוז גבוה</option>
              <option value="medium">בינונית</option>
              <option value="low">קלה</option>
            </select>
          </label>
        </div>

        <label className="field">
          <span>ממתינה ל… (תלויות)</span>
          <select
            multiple
            value={t.dependsOn}
            onChange={(e) => set('dependsOn', [...e.target.selectedOptions].map((o) => o.value))}
            style={{ minHeight: 80 }}
          >
            {others.map((o) => (
              <option key={o.id} value={o.id}>{o.title}</option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>הערות</span>
          <textarea value={t.notes ?? ''} onChange={(e) => set('notes', e.target.value || undefined)} />
        </label>

        <div className="row spread wrap">
          <div className="row">
            <button type="submit" className="btn primary">שמירה</button>
            {t.roleId && t.status === 'open' && (
              <button
                type="button"
                className="btn"
                onClick={() => {
                  saveTask(t);
                  if (scheduleTask(t.id)) onClose();
                }}
              >
                שיבוץ אוטומטי
              </button>
            )}
          </div>
          <button
            type="button"
            className="btn danger ghost"
            onClick={() => {
              deleteTask(t.id);
              onClose();
            }}
          >
            מחיקה
          </button>
        </div>
      </form>
    </Modal>
  );
}
