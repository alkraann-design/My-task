import { useState } from 'react';
import { setLocalOnly, supabase } from '../sync/engine';

type Mode = 'signin' | 'signup' | 'magic';

/** Sign in, create an account, or continue on this device only. */
export function Auth() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);

  const submit = async () => {
    if (!supabase) return;
    setBusy(true);
    setMsg(null);
    const redirect = location.origin + location.pathname;
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirect } });
        if (error) throw error;
        if (!data.session) setMsg({ text: 'נשלח אלייך מייל לאישור החשבון. אחרי האישור אפשר להתחבר.' });
      } else {
        const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect } });
        if (error) throw error;
        setMsg({ text: 'נשלח אלייך קישור כניסה במייל.' });
      }
    } catch (e) {
      setMsg({ text: translate(e instanceof Error ? e.message : String(e)), error: true });
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
    if (error) setMsg({ text: translate(error.message), error: true });
  };

  return (
    <div className="page" style={{ paddingTop: 32, maxWidth: 460 }}>
      <div className="stack" style={{ textAlign: 'center', alignItems: 'center' }}>
        <div style={{ fontSize: '3rem' }} aria-hidden>🧭</div>
        <h1>כל התפקידים שלך, ציר זמן אחד</h1>
        <p className="muted" style={{ margin: 0 }}>
          המשימות שלך נשמרות בחשבון האישי, זמינות בטלפון ובמחשב, ורק את רואה אותן.
        </p>
      </div>

      <section className="card stack">
        <div className="row" role="tablist" aria-label="סוג כניסה">
          {([
            ['signin', 'כניסה'],
            ['signup', 'חשבון חדש'],
            ['magic', 'קישור במייל'],
          ] as const).map(([m, label]) => (
            <button key={m} role="tab" aria-selected={mode === m} className={`chip ${mode === m ? 'on' : ''}`} onClick={() => (setMode(m), setMsg(null))}>
              {label}
            </button>
          ))}
        </div>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label className="field">
            <span>אימייל</span>
            <input id="auth-email" type="email" required autoComplete="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {mode !== 'magic' && (
            <label className="field">
              <span>סיסמה{mode === 'signup' && ' (לפחות 6 תווים)'}</span>
              <input
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
               
              />
            </label>
          )}
          <button className="btn primary" type="submit" disabled={busy} style={{ padding: 12 }}>
            {busy ? 'רגע…' : mode === 'signin' ? 'כניסה' : mode === 'signup' ? 'יצירת חשבון' : 'שליחת קישור'}
          </button>
        </form>
        {msg && (
          <p role={msg.error ? 'alert' : 'status'} style={{ margin: 0, color: msg.error ? 'var(--danger)' : 'var(--ok)' }}>
            {msg.text}
          </p>
        )}
        <div className="row" style={{ gap: 12 }}>
          <hr className="grow" style={{ border: 0, borderTop: '1px solid var(--line)' }} />
          <span className="small muted">או</span>
          <hr className="grow" style={{ border: 0, borderTop: '1px solid var(--line)' }} />
        </div>
        <button className="btn" onClick={google}>המשך עם Google</button>
      </section>

      <button className="btn ghost" onClick={() => setLocalOnly(true)}>
        להמשיך בלי חשבון (הנתונים יישמרו רק במכשיר הזה)
      </button>
    </div>
  );
}

function translate(m: string): string {
  if (/invalid login credentials/i.test(m)) return 'האימייל או הסיסמה לא נכונים';
  if (/already registered|already exists/i.test(m)) return 'כבר יש חשבון עם האימייל הזה. אפשר להתחבר.';
  if (/email not confirmed/i.test(m)) return 'צריך קודם לאשר את החשבון מהמייל שנשלח';
  if (/password/i.test(m) && /at least|short|weak/i.test(m)) return 'הסיסמה קצרה או חלשה מדי';
  if (/provider is not enabled|unsupported provider/i.test(m)) return 'כניסה עם Google עוד לא הופעלה בשרת';
  if (/rate limit|too many/i.test(m)) return 'יותר מדי ניסיונות. נסי שוב בעוד כמה דקות.';
  if (/fetch|network/i.test(m)) return 'אין חיבור לשרת. בדקי את האינטרנט.';
  return m;
}
