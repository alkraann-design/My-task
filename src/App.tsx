import { useEffect, useRef, useState } from 'react';
import { useStore } from './store';
import { Toast } from './components/common';
import { RescheduleSheet } from './components/RescheduleSheet';
import { Today } from './screens/Today';
import { Week } from './screens/Week';
import { Inbox } from './screens/Inbox';
import { Roles } from './screens/Roles';
import { Settings } from './screens/Settings';
import { Focus } from './screens/Focus';
import { Onboarding } from './screens/Onboarding';
import { Auth } from './screens/Auth';
import { useSync } from './sync/engine';

const TABS = [
  { id: 'today', label: 'היום שלי', ico: '☀️' },
  { id: 'week', label: 'שבוע', ico: '📅' },
  { id: 'inbox', label: 'קליטה', ico: '📥' },
  { id: 'roles', label: 'תפקידים', ico: '🎭' },
  { id: 'prefs', label: 'הגדרות', ico: '⚙️' },
] as const;
type Tab = (typeof TABS)[number]['id'];

export function App() {
  const onboarded = useStore((s) => s.settings.onboarded);
  const focus = useStore((s) => s.focus);
  const inboxCount = useStore((s) => s.tasks.filter((t) => t.roleId === null && t.status === 'open').length);
  const [tab, setTab] = useState<Tab>(() => {
    const h = location.hash.slice(1);
    return TABS.some((t) => t.id === h) ? (h as Tab) : 'today';
  });

  useEffect(() => {
    history.replaceState(null, '', `#${tab}`);
    window.scrollTo(0, 0);
  }, [tab]);

  useEffect(() => {
    const onHash = () => {
      const h = location.hash.slice(1);
      if (TABS.some((t) => t.id === h)) setTab(h as Tab);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useAutoFocus();

  const sync = useSync();
  const signedIn = !!sync.session;
  if (sync.enabled && !sync.ready) return <div className="empty" style={{ paddingTop: 80 }}>טוען…</div>;
  if (sync.enabled && !signedIn && !sync.localOnly) {
    return (
      <div className="app">
        <Auth />
        <Toast />
      </div>
    );
  }
  // Signed in on a new device: wait for the account's data before deciding on onboarding.
  if (signedIn && !onboarded && !sync.lastSyncedAt && sync.status !== 'error' && sync.status !== 'offline') {
    return <div className="empty" style={{ paddingTop: 80 }} role="status">טוען את הנתונים שלך…</div>;
  }

  if (!onboarded) {
    return (
      <div className="app">
        <Onboarding />
      </div>
    );
  }

  return (
    <div className="app">
      <main>
        {tab === 'today' && <Today />}
        {tab === 'week' && <Week />}
        {tab === 'inbox' && <Inbox />}
        {tab === 'roles' && <Roles />}
        {tab === 'prefs' && <Settings />}
      </main>
      <nav className="nav" aria-label="ניווט ראשי">
        {TABS.map((t) => (
          <button key={t.id} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
            <span className="ico" aria-hidden>{t.ico}</span>
            {t.label}
            {t.id === 'inbox' && inboxCount > 0 && <span className="badge">{inboxCount}</span>}
          </button>
        ))}
      </nav>
      {focus && <Focus />}
      <RescheduleSheet />
      <Toast />
    </div>
  );
}

/** When enabled, enters focus for the role whose calendar block is running now (once per block). */
function useAutoFocus() {
  const seen = useRef(new Set<string>());
  useEffect(() => {
    const tick = () => {
      const s = useStore.getState();
      if (!s.settings.autoFocus || s.focus || s.reschedule) return;
      const now = Date.now();
      const b = s.blocks.find((x) => !x.rest && x.roleId && x.start <= now && x.end > now);
      if (!b || seen.current.has(b.id)) return;
      seen.current.add(b.id);
      s.setFocus({ roleId: b.roleId!, taskId: b.taskId, startedAt: now });
    };
    tick();
    const t = setInterval(tick, 30_000);
    return () => clearInterval(t);
  }, []);
}
