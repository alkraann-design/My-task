import { useRef, useState, type DragEvent, type MouseEvent } from 'react';
import type { Block } from '../domain/types';
import { MIN, addDays, atMinutes, dayName, fmtDate, fmtDuration, fmtTime, startOfDay, startOfWeek } from '../domain/time';
import { dayLoadMinutes, findConflicts } from '../scheduler';
import { roleById, useStore } from '../store';
import { BlockActions, EventEditor } from '../components/BlockActions';
import { blockLabel, useNow } from '../components/common';

const HOUR_PX = 48;
const SNAP = 15;

export function Week() {
  const s = useStore();
  const now = useNow();
  const [week, setWeek] = useState(startOfWeek(now));
  const [open, setOpen] = useState<Block | null>(null);
  const [moving, setMoving] = useState<Block | null>(null);
  const [dropDay, setDropDay] = useState<number | null>(null);
  const [newEvent, setNewEvent] = useState(false);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const dragId = useRef<string | null>(null);

  const startH = Math.floor(s.settings.dayStart / 60);
  const endH = Math.ceil(s.settings.dayEnd / 60);
  const hours = Array.from({ length: endH - startH }, (_, i) => startH + i);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const conflicts = findConflicts(s.blocks);
  const visible = s.blocks.filter((b) => !hidden.has(b.roleId ?? ''));

  const timeAt = (day: number, clientY: number, el: HTMLElement, durMin: number) => {
    const y = clientY - el.getBoundingClientRect().top;
    let m = startH * 60 + Math.round((y / HOUR_PX) * 60 / SNAP) * SNAP;
    m = Math.max(startH * 60, Math.min(m, endH * 60 - durMin));
    return atMinutes(day, m);
  };

  const onDrop = (day: number) => (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDropDay(null);
    const b = s.blocks.find((x) => x.id === dragId.current);
    dragId.current = null;
    if (!b) return;
    s.moveBlock(b.id, timeAt(day, e.clientY, e.currentTarget, (b.end - b.start) / MIN));
  };

  const onColClick = (day: number) => (e: MouseEvent<HTMLDivElement>) => {
    if (!moving || e.target !== e.currentTarget) return;
    s.moveBlock(moving.id, timeAt(day, e.clientY, e.currentTarget, (moving.end - moving.start) / MIN));
    setMoving(null);
  };

  const weekBudget = s.roles.filter((r) => !r.archived).reduce((a, r) => a + r.weeklyHoursBudget, 0);
  const weekLoad = days.reduce((a, d) => a + dayLoadMinutes(s.blocks, d), 0);

  return (
    <div className="page wide">
      <div className="topbar">
        <div>
          <h1>השבוע</h1>
          <div className="small muted">
            {fmtDate(days[0])}–{fmtDate(days[6])} · מתוכננות {fmtDuration(weekLoad)}
            {weekBudget > 0 && ` מתוך תקציב ${weekBudget} שעות`}
          </div>
        </div>
        <div className="row">
          <button className="icon-btn" onClick={() => setWeek(addDays(week, -7))} aria-label="השבוע הקודם">›</button>
          <button className="btn sm" onClick={() => setWeek(startOfWeek(now))}>השבוע</button>
          <button className="icon-btn" onClick={() => setWeek(addDays(week, 7))} aria-label="השבוע הבא">‹</button>
          <button className="btn sm primary" onClick={() => setNewEvent(true)}>+ אירוע</button>
        </div>
      </div>

      <div className="row wrap" aria-label="סינון תפקידים">
        {s.roles.filter((r) => !r.archived).map((r) => {
          const on = !hidden.has(r.id);
          return (
            <button
              key={r.id}
              className={`chip ${on ? '' : 'muted'}`}
              aria-pressed={on}
              style={on ? { borderColor: r.color } : { opacity: 0.5 }}
              onClick={() => setHidden((h) => {
                const n = new Set(h);
                if (n.has(r.id)) n.delete(r.id);
                else n.add(r.id);
                return n;
              })}
            >
              <span className="dot" style={{ background: r.color }} />
              {r.name}
            </button>
          );
        })}
        {conflicts.size > 0 && <span className="pill danger">{conflicts.size} פריטים בהתנגשות</span>}
      </div>

      {moving && (
        <div className="card row spread" role="status" style={{ borderColor: 'var(--brand)' }}>
          <span>בחרי מקום חדש ל"{blockLabel(moving, s.tasks)}" בלחיצה על היומן</span>
          <button className="btn sm" onClick={() => setMoving(null)}>ביטול</button>
        </div>
      )}

      <div className="card" style={{ padding: 8 }}>
        <div className="week" style={{ ['--hour' as string]: `${HOUR_PX}px` }}>
          <div className="head" />
          {days.map((d) => {
            const load = dayLoadMinutes(s.blocks, d);
            const budget = s.settings.dailyLoadHours * 60;
            const today = d === startOfDay(now);
            return (
              <div key={d} className={`head ${today ? 'today' : ''}`}>
                <div>{dayName(d)}</div>
                <div className="small muted">{fmtDate(d)}</div>
                <div className="load-bar" title={`${fmtDuration(load)} מתוכננות`}>
                  <span style={{ width: `${Math.min(100, (load / budget) * 100)}%`, background: load > budget ? 'var(--danger)' : 'var(--ok)' }} />
                </div>
              </div>
            );
          })}

          <div className="gutter">
            {hours.map((h) => (
              <div key={h}>{String(h).padStart(2, '0')}:00</div>
            ))}
          </div>
          {days.map((d) => {
            const dayBlocks = visible.filter((b) => b.start >= d && b.start < addDays(d, 1));
            return (
              <div
                key={d}
                className={`col ${dropDay === d ? 'drop' : ''}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropDay(d);
                }}
                onDragLeave={() => setDropDay(null)}
                onDrop={onDrop(d)}
                onClick={onColClick(d)}
                style={{ cursor: moving ? 'copy' : undefined }}
              >
                {hours.map((h) => (
                  <div key={h} className="slot" style={{ pointerEvents: 'none' }} />
                ))}
                {dayBlocks.map((b) => {
                  const role = roleById(s.roles, b.roleId);
                  const task = s.tasks.find((t) => t.id === b.taskId);
                  const top = ((b.start - atMinutes(d, startH * 60)) / MIN / 60) * HOUR_PX;
                  const height = Math.max(16, ((b.end - b.start) / MIN / 60) * HOUR_PX - 2);
                  const label = blockLabel(b, s.tasks);
                  return (
                    <button
                      key={b.id}
                      className={['blk', b.rest && 'rest', task?.status === 'done' && 'done', conflicts.has(b.id) && 'conflict'].filter(Boolean).join(' ')}
                      style={{ top, height, background: role?.color ?? '#64748b', cursor: b.locked ? 'pointer' : 'grab' }}
                      draggable={!b.locked}
                      onDragStart={(e) => {
                        dragId.current = b.id;
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpen(b);
                      }}
                      aria-label={`${label}, יום ${dayName(b.start)} ${fmtTime(b.start)}–${fmtTime(b.end)}${b.locked ? ', נעול' : ''}${conflicts.has(b.id) ? ', בהתנגשות' : ''}`}
                      title={`${label} · ${fmtTime(b.start)}–${fmtTime(b.end)}`}
                    >
                      <span className="t">
                        {b.locked && '🔒'}
                        {label}
                      </span>
                      {height > 30 && <span className="s">{fmtTime(b.start)}</span>}
                    </button>
                  );
                })}
                {d === startOfDay(now) && now > atMinutes(d, startH * 60) && now < atMinutes(d, endH * 60) && (
                  <div className="now-line" style={{ top: ((now - atMinutes(d, startH * 60)) / MIN / 60) * HOUR_PX }} />
                )}
              </div>
            );
          })}
        </div>
      </div>
      <p className="small muted">גררי משימה כדי להזיז אותה (במחשב), או לחצי עליה ובחרי "הזזה". פריטים נעולים לא זזים. התנגשויות מסומנות באדום.</p>

      {open && !moving && (
        <WeekBlockMenu
          block={open}
          onMove={() => {
            setMoving(open);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
      {newEvent && <EventEditor day={Math.max(week, startOfDay(now))} onClose={() => setNewEvent(false)} />}
    </div>
  );
}

function WeekBlockMenu({ block, onMove, onClose }: { block: Block; onMove: () => void; onClose: () => void }) {
  const [full, setFull] = useState(block.locked || block.rest);
  if (full) return <BlockActions block={block} onClose={onClose} />;
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="פעולות">
        <button className="btn primary" onClick={onMove}>↕ הזזה למקום אחר ביומן</button>
        <button className="btn" onClick={() => setFull(true)}>פעולות נוספות: בוצע, ביטול, דחייה, נעילה</button>
        <button className="btn ghost" onClick={onClose}>סגירה</button>
      </div>
    </div>
  );
}
