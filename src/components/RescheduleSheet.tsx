import { useEffect, useMemo, useState } from 'react';
import { HOUR, fmtDuration, fmtTime, relDay } from '../domain/time';
import { planAccept, windowMinutes } from '../scheduler';
import { roleById, useStore } from '../store';
import { Modal, RoleDot } from './common';
import { Timeline } from './Timeline';

const HEADLINE = {
  cancelled: (x: string) => `"${x}" בוטל`,
  postponed: (x: string) => `"${x}" נדחתה`,
  'ended-early': (x: string) => `"${x}" הסתיים מוקדם`,
  deleted: (x: string) => `"${x}" הוסר מהיומן`,
};

export function RescheduleSheet() {
  const s = useStore();
  const r = s.reschedule;
  const [picked, setPicked] = useState<string[]>([]);
  const [keepPostpone, setKeepPostpone] = useState(true);
  const [showBA, setShowBA] = useState(true);

  // New set of suggestions: preselect the best unless rest is recommended.
  useEffect(() => {
    if (!r) return;
    setPicked(r.result.recommendRest || !r.result.candidates[0] ? [] : [r.result.candidates[0].taskId]);
  }, [r?.result]);

  const preview = useMemo(() => {
    if (!r) return null;
    const chosen = picked.map((id) => r.result.candidates.find((c) => c.taskId === id)!).filter(Boolean);
    const plan = planAccept(r.window, chosen, s.tasks, s.blocks, () => `preview-${Math.random()}`);
    const after = s.blocks
      .filter((b) => !plan.remove.includes(b.id))
      .map((b) => plan.update.find((u) => u.id === b.id) ?? b)
      .concat(plan.add);
    return { plan, after };
  }, [r, picked, s.tasks, s.blocks]);

  if (!r || !preview) return null;
  const win = windowMinutes(r.window);
  const used = picked.reduce((sum, id) => sum + (r.result.candidates.find((c) => c.taskId === id)?.minutes ?? 0), 0);
  const left = win - used;
  const from = Math.max(Math.floor(r.window.start / HOUR) * HOUR - HOUR, new Date(r.window.start).setHours(0, 0, 0, 0));
  const to = Math.ceil(r.window.end / HOUR) * HOUR + HOUR;
  const postponedTask = r.postponed && s.tasks.find((t) => t.id === r.postponed!.taskId);

  const toggle = (id: string, minutes: number) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : minutes <= left ? [...p, id] : [id]));

  return (
    <Modal title={`${HEADLINE[r.trigger](r.subject)}. התפנו ${fmtDuration(win)}.`} onClose={s.dismissReschedule} labelledBy="resched-title">
      <p className="muted" style={{ margin: 0 }}>
        {relDay(r.window.start, Date.now())} {fmtTime(r.window.start)}–{fmtTime(r.window.end)} · להשתמש בזמן הזה?
      </p>

      {postponedTask && (
        <label className="card row" style={{ padding: 12 }}>
          <input type="checkbox" checked={keepPostpone && !!r.postponed!.slot} disabled={!r.postponed!.slot} onChange={(e) => setKeepPostpone(e.target.checked)} />
          <span className="grow">
            {r.postponed!.slot ? (
              <>
                מועד חדש ל"{postponedTask.title}": <b>{relDay(r.postponed!.slot.start, Date.now())} {fmtTime(r.postponed!.slot.start)}–{fmtTime(r.postponed!.slot.end)}</b>
              </>
            ) : (
              <>לא נמצא מועד פנוי ל"{postponedTask.title}" לפני הדדליין. היא חזרה לרשימת המשימות.</>
            )}
          </span>
        </label>
      )}

      {r.result.recommendRest && (
        <div className="card" style={{ padding: 12, borderColor: 'var(--ok)' }}>
          <b>💤 ההמלצה: להשאיר את הזמן פנוי.</b> <span className="muted">{r.result.restReason}</span>
        </div>
      )}

      <div className="stack" role="group" aria-label="הצעות">
        {r.result.candidates.map((c) => {
          const task = s.tasks.find((t) => t.id === c.taskId)!;
          const role = roleById(s.roles, task.roleId);
          const on = picked.includes(c.taskId);
          return (
            <button key={c.taskId} className="sugg" aria-pressed={on} onClick={() => toggle(c.taskId, c.minutes)}>
              <span className="check" aria-hidden style={on ? { background: 'var(--brand)', borderColor: 'var(--brand)', color: 'var(--brand-ink)' } : {}}>
                {on ? '✓' : ''}
              </span>
              <span className="grow">
                <span className="row" style={{ gap: 6 }}>
                  <RoleDot role={role} />
                  <b>{task.title}</b>
                </span>
                <span className="why" style={{ display: 'block' }}>
                  {fmtDuration(c.minutes)}
                  {c.split && ' (חלק מהמשימה)'} · {c.reason}
                </span>
              </span>
            </button>
          );
        })}
        {r.result.candidates.length === 0 && <p className="empty">אין משימה פתוחה שנכנסת בחלון הזה.</p>}
      </div>

      {picked.length > 0 && left > 0 && <p className="muted small" style={{ margin: 0 }}>יישארו {fmtDuration(left)} פנויות.</p>}

      <div>
        <button className="btn ghost sm" onClick={() => setShowBA((v) => !v)} aria-expanded={showBA}>
          {showBA ? '▾' : '▸'} לפני ואחרי
        </button>
        {showBA && (
          <div className="ba" style={{ marginTop: 8 }}>
            <div>
              <div className="small muted" style={{ marginBottom: 12 }}>לפני</div>
              <Timeline blocks={s.blocks} tasks={s.tasks} roles={s.roles} from={from} to={to} hourPx={40} faded={new Set(preview.plan.remove)} />
            </div>
            <div>
              <div className="small muted" style={{ marginBottom: 12 }}>אחרי</div>
              <Timeline blocks={preview.after} tasks={s.tasks} roles={s.roles} from={from} to={to} hourPx={40} highlight={new Set(preview.plan.add.map((b) => b.id))} />
            </div>
          </div>
        )}
        {picked.map((id) => {
          const c = r.result.candidates.find((x) => x.taskId === id);
          if (!c?.movedFromStart) return null;
          const task = s.tasks.find((t) => t.id === id)!;
          return (
            <p key={id} className="small muted" style={{ margin: '6px 0 0' }}>
              ↩ "{task.title}" מוקדמת מ{relDay(c.movedFromStart, Date.now())} {fmtTime(c.movedFromStart)}
              {c.split ? `; שם יישארו ${fmtDuration(task.estMinutes - c.minutes)}` : '; הזמן שם יתפנה'}.
            </p>
          );
        })}
      </div>

      <div className="row wrap">
        <button className="btn primary" disabled={picked.length === 0 && !(keepPostpone && r.postponed?.slot)} onClick={() => s.acceptSuggestion(picked, keepPostpone)}>
          קבלה{picked.length > 1 ? ` (${picked.length})` : ''}
        </button>
        <button className="btn" onClick={s.anotherSuggestion}>הצעה אחרת</button>
        <button className="btn" onClick={() => s.keepRest(keepPostpone)}>השארת זמן פנוי</button>
        <button className="btn ghost" onClick={s.dismissReschedule}>לא עכשיו</button>
      </div>
      {r.sourceChangeSetId && (r.trigger === 'cancelled' || r.trigger === 'deleted' || r.trigger === 'postponed') && (
        <button
          className="btn ghost sm"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => {
            const id = r.sourceChangeSetId!;
            s.dismissReschedule();
            s.undo(id);
          }}
        >
          ↶ בעצם זה לא {r.trigger === 'postponed' ? 'נדחה' : 'בוטל'}: לשחזר את הלו"ז המקורי
        </button>
      )}
      <p className="small muted" style={{ margin: 0 }}>שום דבר לא משתנה בלו"ז לפני קבלה, ואפשר לבטל כל שינוי.</p>
    </Modal>
  );
}
