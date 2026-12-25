import { useState } from 'react';
import type { Block, Task } from '../domain/types';
import { MIN, addDays, atMinutes, dayName, fmtDate, fmtDuration, fmtTime, startOfDay } from '../domain/time';
import { dayLoadMinutes, whatNow } from '../scheduler';
import { roleById, useStore } from '../store';
import { BlockActions, EventEditor } from '../components/BlockActions';
import { RoleDot, TaskRow, blockLabel, useNow } from '../components/common';
import { TaskEditor } from '../components/TaskEditor';
import { Timeline } from '../components/Timeline';

export function Today() {
  const s = useStore();
  const now = useNow();
  const [day, setDay] = useState(startOfDay(now));
  const [openBlock, setOpenBlock] = useState<Block | null>(null);
  const [openTask, setOpenTask] = useState<Task | null>(null);
  const [newEvent, setNewEvent] = useState(false);
  const isToday = day === startOfDay(now);

  const from = atMinutes(day, Math.floor(s.settings.dayStart / 60) * 60);
  const to = atMinutes(day, Math.ceil(s.settings.dayEnd / 60) * 60);
  const dayBlocks = s.blocks.filter((b) => b.end > startOfDay(day) && b.start < addDays(day, 1));

  // load by role
  const loadMin = dayLoadMinutes(s.blocks, day);
  const budget = s.settings.dailyLoadHours * 60;
  const byRole = new Map<string, number>();
  for (const b of dayBlocks) if (!b.rest) byRole.set(b.roleId ?? '', (byRole.get(b.roleId ?? '') ?? 0) + (b.end - b.start) / MIN);
  const over = loadMin > budget;

  const current = dayBlocks.find((b) => !b.rest && b.start <= now && b.end > now);
  const next = dayBlocks.filter((b) => !b.rest && b.start > now).sort((a, b) => a.start - b.start)[0];
  const ranked = whatNow(s.tasks, s.blocks, s.settings, now)
    .map((x) => s.tasks.find((t) => t.id === x.taskId)!)
    .filter((t) => !s.blocks.some((b) => b.taskId === t.id && b.end > now))
    .slice(0, 5);

  return (
    <div className="page">
      <div className="topbar">
        <div>
          <h1>{isToday ? 'היום שלי' : `יום ${dayName(day)}`}</h1>
          <div className="muted small">
            יום {dayName(day)}, {fmtDate(day)}
          </div>
        </div>
        <div className="row">
          <button className="icon-btn" onClick={() => setDay(addDays(day, -1))} aria-label="היום הקודם">›</button>
          {!isToday && <button className="btn sm" onClick={() => setDay(startOfDay(now))}>היום</button>}
          <button className="icon-btn" onClick={() => setDay(addDays(day, 1))} aria-label="היום הבא">‹</button>
        </div>
      </div>

      <section className="card stack" aria-label="עומס יומי">
        <div className="row spread">
          <h3>עומס היום</h3>
          <span className={over ? 'pill danger' : 'pill'}>
            {fmtDuration(loadMin)} מתוך {fmtDuration(budget)}
          </span>
        </div>
        <div className="meter" role="img" aria-label={`מתוכננות ${Math.round(loadMin / 60)} שעות מתוך ${s.settings.dailyLoadHours}`}>
          {[...byRole].map(([rid, m]) => (
            <span key={rid} style={{ width: `${Math.min(100, (m / Math.max(budget, loadMin)) * 100)}%`, background: roleById(s.roles, rid)?.color ?? '#64748b' }} />
          ))}
        </div>
        <div className="row wrap small muted">
          {[...byRole].map(([rid, m]) => (
            <span key={rid} className="row" style={{ gap: 4 }}>
              <RoleDot role={roleById(s.roles, rid)} />
              {roleById(s.roles, rid)?.name ?? 'אחר'} {fmtDuration(m)}
            </span>
          ))}
        </div>
        {over && <p style={{ margin: 0, color: 'var(--danger)' }} className="small">⚠ היום עמוס מעבר למה שהגדרת. כדאי לדחות משהו שאינו דחוף.</p>}
      </section>

      {isToday && (current || next) && (
        <section className="card" aria-label="המשימה הבאה">
          {[current && { b: current, label: 'עכשיו' }, next && { b: next, label: `הבא · ${fmtTime(next.start)}` }]
            .filter(Boolean)
            .slice(0, current ? 2 : 1)
            .map((x) => {
              const { b, label } = x as { b: Block; label: string };
              const role = roleById(s.roles, b.roleId);
              const task = s.tasks.find((t) => t.id === b.taskId);
              return (
                <div key={b.id} className="row spread" style={{ padding: '6px 0' }}>
                  <div className="grow">
                    <div className="small muted">{label}</div>
                    <div className="row" style={{ gap: 6 }}>
                      <RoleDot role={role} />
                      <b>{blockLabel(b, s.tasks)}</b>
                    </div>
                    <div className="small muted">
                      {fmtTime(b.start)}–{fmtTime(b.end)}
                      {b === current && ` · נשארו ${fmtDuration((b.end - now) / MIN)}`}
                    </div>
                  </div>
                  {b === current && (
                    <button className="btn sm" onClick={() => s.endEarly(b.id)}>{task ? 'סיימתי' : 'הסתיים מוקדם'}</button>
                  )}
                  <button className="btn sm ghost" onClick={() => setOpenBlock(b)}>עוד</button>
                </div>
              );
            })}
        </section>
      )}

      {isToday && ranked.length > 0 && (
        <section className="card" aria-label="מה עכשיו">
          <div className="row spread">
            <h3>מה עכשיו</h3>
            <span className="small muted">לפי דדליין, חשיבות ומשך</span>
          </div>
          {ranked.map((t) => (
            <TaskRow
              key={t.id}
              task={t}
              now={now}
              onOpen={() => setOpenTask(t)}
              actions={
                <button className="btn sm" onClick={() => s.scheduleTask(t.id)} title="שיבוץ בזמן הפנוי הראשון">
                  שיבוץ
                </button>
              }
            />
          ))}
        </section>
      )}

      <section className="card">
        <div className="row spread" style={{ marginBottom: 12 }}>
          <h3>ציר הזמן</h3>
          <button className="btn sm" onClick={() => setNewEvent(true)}>+ אירוע</button>
        </div>
        <Timeline
          blocks={dayBlocks}
          tasks={s.tasks}
          roles={s.roles}
          from={from}
          to={to}
          now={isToday ? now : undefined}
          onBlock={setOpenBlock}
        />
        {dayBlocks.length === 0 && <p className="empty">אין עדיין כלום ביום הזה. הוסיפי אירוע או שבצי משימה.</p>}
        <p className="small muted">לחיצה על משימה או אירוע: בוצע, ביטול, דחייה, נעילה.</p>
      </section>

      {openBlock && <BlockActions block={openBlock} onClose={() => setOpenBlock(null)} />}
      {openTask && <TaskEditor task={openTask} onClose={() => setOpenTask(null)} />}
      {newEvent && <EventEditor day={day} onClose={() => setNewEvent(false)} />}
    </div>
  );
}
