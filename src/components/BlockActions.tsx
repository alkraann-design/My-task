import { useState } from 'react';
import type { Block } from '../domain/types';
import { MIN, fmtDuration, fmtTime, relDay, startOfDay } from '../domain/time';
import { roleById, useStore } from '../store';
import { Modal, RoleChip, blockLabel, useNow } from './common';
import { TaskEditor } from './TaskEditor';

/** What can be done with something on the calendar. */
export function BlockActions({ block, onClose }: { block: Block; onClose: () => void }) {
  const s = useStore();
  const now = useNow(10_000);
  const [editTask, setEditTask] = useState(false);
  const [editEvent, setEditEvent] = useState(false);
  const task = s.tasks.find((t) => t.id === block.taskId);
  const role = roleById(s.roles, block.roleId);
  const running = now >= block.start && now < block.end;
  const future = block.end > now;
  const act = (fn: () => void) => {
    fn();
    onClose();
  };

  if (editTask && task) return <TaskEditor task={task} onClose={onClose} />;
  if (editEvent) return <EventEditor block={block} onClose={onClose} />;

  return (
    <Modal title={blockLabel(block, s.tasks)} onClose={onClose}>
      <div className="row wrap muted">
        <RoleChip role={role} />
        <span>
          · {relDay(block.start, now)} {fmtTime(block.start)}–{fmtTime(block.end)} ({fmtDuration((block.end - block.start) / MIN)})
        </span>
        {block.locked && <span className="pill">🔒 נעול</span>}
        {block.rest && <span className="pill">זמן פנוי מכוון</span>}
      </div>

      {block.rest ? (
        <button className="btn" onClick={() => act(() => s.deleteBlock(block.id))}>הסרת הזמן הפנוי</button>
      ) : (
        <div className="stack">
          {task && task.status === 'open' && (
            <button className="btn primary" onClick={() => act(() => (running ? s.endEarly(block.id) : s.completeTask(task.id)))}>
              ✓ בוצע{running ? ' (סיימתי מוקדם, מצאו לי מה לעשות)' : ''}
            </button>
          )}
          {!task && running && (
            <button className="btn primary" onClick={() => act(() => s.endEarly(block.id))}>הסתיים מוקדם</button>
          )}
          {future && (
            <div className="grid2">
              <button className="btn" onClick={() => act(() => s.cancelBlock(block.id, 'cancelled'))} disabled={block.locked}>
                ✕ {task ? 'ביטול המשימה' : 'האירוע בוטל'}
              </button>
              {task && (
                <button className="btn" onClick={() => act(() => s.cancelBlock(block.id, 'postponed'))} disabled={block.locked}>
                  ⏭ דחייה למועד אחר
                </button>
              )}
            </div>
          )}
          {block.locked && future && <p className="muted small" style={{ margin: 0 }}>זה נעול. כדי לבטל או להזיז, קודם צריך לשחרר את הנעילה.</p>}
          <div className="row wrap">
            <button className="btn sm" onClick={() => s.toggleLock(block.id)}>{block.locked ? '🔓 שחרור נעילה' : '🔒 נעילה (לא יזוז)'}</button>
            {task ? (
              <button className="btn sm" onClick={() => setEditTask(true)}>עריכת המשימה</button>
            ) : (
              <button className="btn sm" onClick={() => setEditEvent(true)}>עריכת האירוע</button>
            )}
            <button className="btn sm" onClick={() => s.setFocus({ roleId: block.roleId ?? '', taskId: task?.id, startedAt: Date.now() })} disabled={!block.roleId}>
              מצב פוקוס
            </button>
            <button className="btn sm danger ghost" onClick={() => act(() => s.deleteBlock(block.id))}>הסרה מהיומן</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Add or edit a fixed event (shift, lecture, meeting, pickup). */
export function EventEditor({ block, day, onClose }: { block?: Block; day?: number; onClose: () => void }) {
  const { roles, addEvent, updateBlock } = useStore();
  const base = day ?? startOfDay(Date.now());
  const pad = (n: number) => String(n).padStart(2, '0');
  const dateStr = (t: number) => {
    const d = new Date(t);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const nextHour = new Date();
  nextHour.setMinutes(0, 0, 0);
  nextHour.setHours(nextHour.getHours() + 1);
  const [title, setTitle] = useState(block?.title ?? '');
  const [roleId, setRoleId] = useState(block?.roleId ?? roles.find((r) => !r.archived)?.id ?? null);
  const [date, setDate] = useState(dateStr(block?.start ?? base));
  const [start, setStart] = useState(fmtTime(block?.start ?? nextHour.getTime()));
  const [end, setEnd] = useState(fmtTime(block?.end ?? nextHour.getTime() + 3600_000));
  const [locked, setLocked] = useState(block?.locked ?? false);
  const startT = new Date(`${date}T${start}`).getTime();
  const endT = new Date(`${date}T${end}`).getTime();
  const valid = title.trim() && endT > startT;

  return (
    <Modal title={block ? 'עריכת אירוע' : 'אירוע חדש ביומן'} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          const b = { roleId, title: title.trim(), start: startT, end: endT, locked };
          if (block) updateBlock({ ...block, ...b });
          else addEvent(b);
          onClose();
        }}
      >
        <label className="field">
          <span>שם האירוע</span>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="משמרת, הרצאה, איסוף מהגן…" required />
        </label>
        <div className="row wrap" role="radiogroup" aria-label="תפקיד">
          {roles.filter((r) => !r.archived).map((r) => (
            <button type="button" key={r.id} role="radio" aria-checked={roleId === r.id} className={`chip ${roleId === r.id ? 'on' : ''}`} onClick={() => setRoleId(r.id)}>
              <span className="dot" style={{ background: r.color }} />
              {r.name}
            </button>
          ))}
        </div>
        <div className="grid2">
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>תאריך</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span>התחלה</span>
            <input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
          </label>
          <label className="field">
            <span>סיום</span>
            <input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        <label className="row">
          <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
          נעול: המערכת לעולם לא תזיז או תציע לשנות אותו
        </label>
        {!valid && title && <p className="small" style={{ color: 'var(--danger)', margin: 0 }}>שעת הסיום צריכה להיות אחרי שעת ההתחלה</p>}
        <button className="btn primary" type="submit" disabled={!valid}>שמירה</button>
      </form>
    </Modal>
  );
}
