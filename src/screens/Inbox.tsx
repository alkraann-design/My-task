import { useRef, useState } from 'react';
import type { Task } from '../domain/types';
import { parseQuickAdd, suggestRole } from '../domain/quickAdd';
import { fmtDuration, relDay } from '../domain/time';
import { useStore } from '../store';
import { TaskRow, useNow } from '../components/common';
import { TaskEditor } from '../components/TaskEditor';

/* Web Speech API typing (not in lib.dom for all browsers). */
type Rec = { lang: string; interimResults: boolean; start(): void; stop(): void; onresult: ((e: any) => void) | null; onend: (() => void) | null; onerror: ((e: any) => void) | null };
const SpeechRec: (new () => Rec) | undefined = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;

export function Inbox() {
  const s = useStore();
  const now = useNow();
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [open, setOpen] = useState<Task | null>(null);
  const rec = useRef<Rec | null>(null);
  const preview = text.trim() ? parseQuickAdd(text, now) : null;

  const submit = () => {
    if (!preview?.title) return;
    const hinted = preview.roleHint ? suggestRole(preview.title, s.roles, [], preview.roleHint) : undefined;
    s.addTask({
      title: preview.title,
      estMinutes: preview.estMinutes ?? 30,
      deadline: preview.deadline,
      importance: preview.importance ?? 2,
      roleId: hinted?.id ?? null,
    });
    s.setToast({ id: String(Date.now()), text: hinted ? `נוספה ל${hinted.name}` : 'נוספה לתיבת הקליטה' });
    setText('');
  };

  const toggleMic = () => {
    if (!SpeechRec) return;
    if (listening) {
      rec.current?.stop();
      return;
    }
    const r = new SpeechRec();
    r.lang = 'he-IL';
    r.interimResults = true;
    r.onresult = (e) => setText(Array.from(e.results as ArrayLike<any>).map((x: any) => x[0].transcript).join(' '));
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    r.start();
    setListening(true);
  };

  const inbox = s.tasks.filter((t) => t.roleId === null && t.status === 'open');
  const unscheduled = s.tasks.filter(
    (t) => t.roleId !== null && t.status === 'open' && !s.blocks.some((b) => b.taskId === t.id && b.end > now),
  );
  const history = s.tasks.filter((t) => t.roleId !== null);
  const roles = s.roles.filter((r) => !r.archived);

  return (
    <div className="page">
      <h1>תיבת קליטה</h1>

      <form
        className="card stack"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <label htmlFor="quick" className="sr-only">משימה חדשה</label>
        <div className="quick">
          <input
            id="quick"
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="מה צריך לעשות? למשל: סיכום מאמר עד יום ראשון שעה !"
            autoComplete="off"
            enterKeyHint="done"
          />
          {SpeechRec && (
            <button type="button" className={`btn mic ${listening ? 'on' : ''}`} onClick={toggleMic} aria-label={listening ? 'עצירת הקלטה' : 'הוספה בקול'} aria-pressed={listening}>
              🎤
            </button>
          )}
          <button className="btn primary" type="submit" disabled={!preview?.title}>הוספה</button>
        </div>
        {preview && (
          <div className="row wrap small muted" aria-live="polite">
            <span>"{preview.title}"</span>
            {preview.estMinutes && <span className="pill">{fmtDuration(preview.estMinutes)}</span>}
            {preview.deadline && <span className="pill">דדליין {relDay(preview.deadline, now)}</span>}
            {preview.importance === 3 && <span className="pill warn">חשוב</span>}
            {preview.roleHint && <span className="pill">#{preview.roleHint}</span>}
          </div>
        )}
        <p className="small muted" style={{ margin: 0 }}>
          אפשר לכתוב בשורה אחת: משך ("45 דק'", "שעתיים"), מועד ("מחר", "יום חמישי", "12/1"), "!" לחשוב, ו-#תפקיד.
        </p>
      </form>

      <section className="card">
        <div className="row spread">
          <h2>ממתינות לשיוך</h2>
          <span className="pill">{inbox.length}</span>
        </div>
        {inbox.length === 0 && <p className="empty">התיבה ריקה. 🎉</p>}
        {inbox.map((t) => {
          const guess = suggestRole(t.title, s.roles, history);
          return (
            <div key={t.id} className="task-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div className="row">
                <div className="grow">
                  <div className="task-title" role="button" tabIndex={0} onClick={() => setOpen(t)} onKeyDown={(e) => e.key === 'Enter' && setOpen(t)}>
                    {t.title}
                  </div>
                  <div className="task-meta">
                    <span>{fmtDuration(t.estMinutes)}</span>
                    {t.deadline && <span>· דדליין {relDay(t.deadline, now)}</span>}
                  </div>
                </div>
                <button className="icon-btn" onClick={() => s.deleteTask(t.id)} aria-label={`מחיקת ${t.title}`}>🗑</button>
              </div>
              <div className="row wrap" style={{ marginTop: 6 }}>
                {guess && (
                  <button className="btn sm primary" onClick={() => s.saveTask({ ...t, roleId: guess.id })}>
                    לשייך ל{guess.name}?
                  </button>
                )}
                {roles
                  .filter((r) => r.id !== guess?.id)
                  .map((r) => (
                    <button key={r.id} className="chip" onClick={() => s.saveTask({ ...t, roleId: r.id })}>
                      <span className="dot" style={{ background: r.color }} />
                      {r.name}
                    </button>
                  ))}
              </div>
            </div>
          );
        })}
      </section>

      <section className="card">
        <div className="row spread">
          <h2>משימות שעוד לא שובצו</h2>
          <span className="pill">{unscheduled.length}</span>
        </div>
        {unscheduled.length === 0 && <p className="empty">כל המשימות הפתוחות כבר ביומן.</p>}
        {unscheduled
          .sort((a, b) => (a.deadline ?? Infinity) - (b.deadline ?? Infinity))
          .map((t) => (
            <TaskRow key={t.id} task={t} now={now} onOpen={() => setOpen(t)} actions={<button className="btn sm" onClick={() => s.scheduleTask(t.id)}>שיבוץ</button>} />
          ))}
      </section>

      {open && <TaskEditor task={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
