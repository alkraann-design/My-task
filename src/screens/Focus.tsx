import { useEffect } from 'react';
import { MIN, fmtTime } from '../domain/time';
import { roleById, useStore } from '../store';
import { TaskRow, useNow } from '../components/common';

function clock(ms: number): string {
  const sec = Math.max(0, Math.floor(Math.abs(ms) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${ms < 0 ? '+' : ''}${h ? `${h}:` : ''}${p(m)}:${p(s)}`;
}

/** Shows one role only; everything else is hidden until exit. */
export function Focus() {
  const s = useStore();
  const f = s.focus!;
  const now = useNow(1000);
  const role = roleById(s.roles, f.roleId);
  const task = s.tasks.find((t) => t.id === f.taskId && t.status === 'open');
  const open = s.tasks.filter((t) => t.roleId === f.roleId && t.status === 'open' && t.id !== task?.id);
  const today = s.blocks
    .filter((b) => b.roleId === f.roleId && b.end > now && b.start < now + 16 * 3600_000)
    .sort((a, b) => a.start - b.start)
    .slice(0, 4);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && s.setFocus(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s]);

  const elapsed = f.startedAt ? now - f.startedAt : 0;
  const remaining = task ? task.estMinutes * MIN - elapsed : null;

  return (
    <div className="focus" style={{ background: `linear-gradient(160deg, ${role?.color ?? '#333'}, #111 140%)` }} role="dialog" aria-modal="true" aria-label={`מצב פוקוס: ${role?.name ?? ''}`}>
      <div className="inner">
        <div className="row spread">
          <div>
            <div className="muted small">מצב פוקוס</div>
            <h1>{role?.name}</h1>
          </div>
          <button className="btn" onClick={() => s.setFocus(null)}>יציאה מפוקוס</button>
        </div>

        <div className="card stack" style={{ alignItems: 'center' }}>
          {task ? (
            <>
              <div className="muted">עובדת על</div>
              <h2 style={{ textAlign: 'center' }}>{task.title}</h2>
              <div className="timer" aria-live="off">{clock(remaining!)}</div>
              <div className="muted small">{remaining! >= 0 ? 'נשאר לפי ההערכה' : 'מעבר להערכה'}</div>
              <div className="row">
                <button
                  className="btn primary"
                  onClick={() => {
                    s.completeTask(task.id);
                    s.setFocus({ roleId: f.roleId, startedAt: Date.now() });
                  }}
                >
                  ✓ סיימתי
                </button>
                <button className="btn" onClick={() => s.setFocus({ roleId: f.roleId, startedAt: Date.now() })}>החלפת משימה</button>
              </div>
            </>
          ) : (
            <>
              <div className="timer">{clock(elapsed)}</div>
              <div className="muted">בחרי משימה כדי להתחיל</div>
            </>
          )}
        </div>

        {today.length > 0 && (
          <div className="card">
            <h3>ביומן של {role?.name}</h3>
            {today.map((b) => (
              <div key={b.id} className="row small" style={{ padding: '4px 0' }}>
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtTime(b.start)}</span>
                <span>{b.title ?? s.tasks.find((t) => t.id === b.taskId)?.title}</span>
              </div>
            ))}
          </div>
        )}

        <div className="card">
          <h3>משימות פתוחות</h3>
          {open.length === 0 && <p className="muted">אין משימות פתוחות נוספות בתפקיד הזה.</p>}
          {open.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              now={now}
              onOpen={() => s.setFocus({ roleId: f.roleId, taskId: t.id, startedAt: Date.now() })}
              actions={
                <button className="btn sm" onClick={() => s.setFocus({ roleId: f.roleId, taskId: t.id, startedAt: Date.now() })}>
                  ▶ התחלה
                </button>
              }
            />
          ))}
        </div>
      </div>
    </div>
  );
}
