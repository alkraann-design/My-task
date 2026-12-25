import { useRef } from 'react';
import { MIN, fmtDuration } from '../domain/time';
import { useStore } from '../store';
import { demoData } from '../seed';
import { ConfirmButton } from '../components/ConfirmButton';

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromHHMM = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
};

export function Settings() {
  const s = useStore();
  const file = useRef<HTMLInputElement>(null);
  const st = s.settings;

  // Success metrics from the spec, computed from local logs.
  const shown = s.suggestionLog.filter((l) => l.outcome !== 'pending');
  const accepted = shown.filter((l) => l.outcome === 'accepted');
  const rest = shown.filter((l) => l.outcome === 'rest');
  const acceptSets = s.changeSets.filter((c) => c.label.startsWith('הלו"ז עודכן'));
  const reverted = acceptSets.filter((c) => c.reverted).length;
  const freedMin = shown.reduce((a, l) => a + (l.windowEnd - l.windowStart) / MIN, 0);
  const usedMin = [...accepted, ...rest].reduce((a, l) => a + (l.windowEnd - l.windowStart) / MIN, 0);
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');

  const exportData = () => {
    const { roles, tasks, blocks, settings, suggestionLog } = s;
    const blob = new Blob([JSON.stringify({ roles, tasks, blocks, settings, suggestionLog }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `roles-tasks-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const copyData = async () => {
    const { roles, tasks, blocks, settings, suggestionLog } = s;
    try {
      await navigator.clipboard.writeText(JSON.stringify({ roles, tasks, blocks, settings, suggestionLog }));
      s.setToast({ id: String(Date.now()), text: 'הנתונים הועתקו' });
    } catch {
      s.setToast({ id: String(Date.now()), text: 'ההעתקה לא הצליחה בדפדפן הזה' });
    }
  };

  const importData = async (f: File) => {
    try {
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.roles) || !Array.isArray(d.tasks) || !Array.isArray(d.blocks)) throw new Error();
      s.importData(d);
      s.setToast({ id: String(Date.now()), text: 'הנתונים יובאו' });
    } catch {
      s.setToast({ id: String(Date.now()), text: 'הקובץ לא תקין' });
    }
  };

  return (
    <div className="page">
      <h1>הגדרות</h1>

      <section className="card stack">
        <h2>שעות ועומס</h2>
        <div className="grid2">
          <label className="field">
            <span>תחילת היום</span>
            <input type="time" value={hhmm(st.dayStart)} onChange={(e) => s.saveSettings({ dayStart: fromHHMM(e.target.value) })} />
          </label>
          <label className="field">
            <span>סוף היום</span>
            <input type="time" value={hhmm(st.dayEnd)} onChange={(e) => s.saveSettings({ dayEnd: fromHHMM(e.target.value) })} />
          </label>
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>מקסימום שעות מתוכננות ביום: {st.dailyLoadHours}</span>
            <input type="range" min={4} max={16} value={st.dailyLoadHours} onChange={(e) => s.saveSettings({ dailyLoadHours: Number(e.target.value) })} />
          </label>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          המערכת לא תשבץ משימות מחוץ לשעות האלה, ומעבר לעומס הזה היא תמליץ להשאיר זמן פנוי.
        </p>
      </section>

      <section className="card stack">
        <h2>רמת אוטומציה</h2>
        {[
          ['suggest', 'הצעה בלבד', 'המערכת מציעה, ואת מאשרת כל שינוי.', true],
          ['partial', 'אוטומטי חלקי', 'שינויים בתוך אותו יום מתבצעים לבד. בגרסה הבאה.', false],
          ['full', 'אוטומטי מלא', 'המערכת מתקנת הכול ושולחת סיכום. בגרסה הבאה.', false],
        ].map(([v, title, desc, enabled]) => (
          <label key={v as string} className="row" style={{ alignItems: 'flex-start', opacity: enabled ? 1 : 0.55 }}>
            <input type="radio" name="automation" checked={st.automation === v} disabled={!enabled} readOnly />
            <span>
              <b>{title as string}</b>
              <div className="small muted">{desc as string}</div>
            </span>
          </label>
        ))}
        <label className="row">
          <input type="checkbox" checked={st.autoFocus} onChange={(e) => s.saveSettings({ autoFocus: e.target.checked })} />
          <span>
            כניסה אוטומטית למצב פוקוס כשמתחיל אירוע ביומן
            <div className="small muted">למשל: בזמן משמרת יוצגו רק משימות העבודה.</div>
          </span>
        </label>
      </section>

      <section className="card stack">
        <h2>חיבורים</h2>
        {['Google Calendar', 'Outlook Calendar'].map((n) => (
          <div key={n} className="row spread">
            <span>{n}</span>
            <button className="btn sm" disabled title="דורש שרת וחיבור OAuth">בקרוב</button>
          </div>
        ))}
        <p className="small muted" style={{ margin: 0 }}>
          הגרסה הזו שומרת הכול על המכשיר בלבד. סנכרון יומנים דורש שרת ויתווסף בשלב הבא.
        </p>
      </section>

      <section className="card stack">
        <h2>איך התכנון מחדש עובד בשבילך</h2>
        <div className="grid2 small">
          <div>הצעות שהתקבלו</div>
          <b>{pct(accepted.length, shown.length)} ({accepted.length}/{shown.length})</b>
          <div>"ביטול פעולה" אחרי קבלה</div>
          <b>{pct(reverted, acceptSets.length)}</b>
          <div>זמן שהתפנה ונוצל (כולל מנוחה)</div>
          <b>
            {pct(usedMin, freedMin)} ({fmtDuration(usedMin)} מתוך {fmtDuration(freedMin)})
          </b>
          <div>משימות שבוצעו</div>
          <b>{s.tasks.filter((t) => t.status === 'done').length}</b>
        </div>
      </section>

      <section className="card stack">
        <h2>הנתונים שלך</h2>
        <div className="row wrap">
          <button className="btn" onClick={exportData}>ייצוא לקובץ</button>
          <button className="btn" onClick={() => file.current?.click()}>ייבוא מקובץ</button>
          <input ref={file} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importData(e.target.files[0])} />
          <button className="btn" onClick={copyData}>העתקה כטקסט</button>
          <ConfirmButton question="לטעון שבוע לדוגמה? הנתונים הקיימים יוחלפו." onConfirm={() => s.importData({ ...demoData(Date.now()), settings: { ...st, onboarded: true } })}>
            טעינת נתוני דוגמה
          </ConfirmButton>
          <ConfirmButton className="btn danger" question="למחוק את כל המידע מהמכשיר? אי אפשר לשחזר." onConfirm={s.resetAll}>
            מחיקת כל המידע
          </ConfirmButton>
        </div>
      </section>
    </div>
  );
}
