import { useState } from 'react';
import { useStore } from '../store';
import { PRESET_ROLES, ROLE_COLORS, demoData, makeRole } from '../seed';

export function Onboarding() {
  const s = useStore();
  const [picked, setPicked] = useState<Record<string, number>>({ לימודים: 20, עבודה: 16 });
  const [custom, setCustom] = useState('');
  const names = [...new Set([...PRESET_ROLES.map((r) => r.name), ...Object.keys(picked)])];

  const toggle = (name: string) =>
    setPicked((p) => {
      const n = { ...p };
      if (name in n) delete n[name];
      else n[name] = PRESET_ROLES.find((r) => r.name === name)?.hours ?? 5;
      return n;
    });

  const start = () => {
    const roles = Object.entries(picked).map(([name, h], i) => makeRole(name, h, i));
    s.importData({ roles, settings: { ...s.settings, onboarded: true } });
  };

  return (
    <div className="page" style={{ paddingTop: 32 }}>
      <div className="stack" style={{ textAlign: 'center', alignItems: 'center' }}>
        <div style={{ fontSize: '3rem' }} aria-hidden>🧭</div>
        <h1>כל התפקידים שלך, ציר זמן אחד</h1>
        <p className="muted" style={{ maxWidth: 460, margin: 0 }}>
          מרכזים את המשימות מכל התפקידים, רואים איפה הזמן הולך, וכשמשהו מתבטל מקבלים הצעה מה לעשות בזמן שהתפנה.
        </p>
      </div>

      <section className="card stack">
        <h2>אילו תפקידים את ממלאת?</h2>
        <div className="row wrap">
          {names.map((n, i) => (
            <button key={n} className={`chip ${n in picked ? 'on' : ''}`} aria-pressed={n in picked} onClick={() => toggle(n)}>
              <span className="dot" style={{ background: ROLE_COLORS[i % ROLE_COLORS.length] }} />
              {n}
            </button>
          ))}
        </div>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const n = custom.trim();
            if (n && !(n in picked)) setPicked({ ...picked, [n]: 5 });
            setCustom('');
          }}
        >
          <input type="text" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="תפקיד אחר (למשל: אימון כדורגל)" aria-label="תפקיד אחר" />
          <button className="btn" type="submit">הוספה</button>
        </form>

        {Object.keys(picked).length > 0 && (
          <div className="stack">
            <div className="small muted">כמה שעות בשבוע את רוצה לתת לכל תפקיד? (אפשר לשנות אחר כך)</div>
            {Object.entries(picked).map(([n, h]) => (
              <label key={n} className="row">
                <span style={{ width: 110 }}>{n}</span>
                <input type="range" min={1} max={40} value={h} onChange={(e) => setPicked({ ...picked, [n]: Number(e.target.value) })} className="grow" aria-label={`שעות שבועיות ל${n}`} />
                <span style={{ width: 56, textAlign: 'end' }}>{h} ש'</span>
              </label>
            ))}
          </div>
        )}
      </section>

      <div className="stack">
        <button className="btn primary" style={{ padding: 14 }} disabled={!Object.keys(picked).length} onClick={start}>
          להתחיל
        </button>
        <button className="btn ghost" onClick={() => s.importData({ ...demoData(Date.now()), settings: { ...s.settings, onboarded: true } })}>
          או: לנסות עם שבוע לדוגמה (סטודנטית, עובדת ומתנדבת)
        </button>
      </div>
    </div>
  );
}
