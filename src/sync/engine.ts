/**
 * Connects the local store to Supabase.
 *
 * The app keeps working from local storage at all times. When signed in, every
 * change is pushed shortly after it happens, and the server is pulled on start,
 * on focus, when the connection returns and once a minute. Pulls use a
 * three-way merge (see merge.ts), so unpushed offline edits are never lost.
 */
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { create } from 'zustand';
import type { Settings } from '../domain/types';
import { DEFAULT_SETTINGS, useStore } from '../store';
import { TABLES, fromRow, ordered, settingsFromRow, toRow, type Collections } from './mapping';
import { diff, emptySnapshot, merge, snapshot, type Snapshot } from './merge';

const URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabase: SupabaseClient | null = URL && KEY ? createClient(URL, KEY) : null;

export type SyncStatus = 'off' | 'syncing' | 'synced' | 'offline' | 'error';

interface SyncState {
  /** Supabase is configured for this build. */
  enabled: boolean;
  /** Auth state has been read (avoid flashing the sign-in screen). */
  ready: boolean;
  session: Session | null;
  /** The person chose to use the app without an account on this device. */
  localOnly: boolean;
  status: SyncStatus;
  error?: string;
  lastSyncedAt?: number;
  pending: number;
}

const LOCAL_ONLY_KEY = 'roles-tasks-local-only';
const META_KEY = 'roles-tasks-sync';

function readLocalOnly(): boolean {
  try {
    return localStorage.getItem(LOCAL_ONLY_KEY) === '1';
  } catch {
    return false;
  }
}

export const useSync = create<SyncState>(() => ({
  enabled: !!supabase,
  ready: !supabase,
  session: null,
  localOnly: readLocalOnly(),
  status: 'off',
  pending: 0,
}));

export function setLocalOnly(v: boolean) {
  try {
    if (v) localStorage.setItem(LOCAL_ONLY_KEY, '1');
    else localStorage.removeItem(LOCAL_ONLY_KEY);
  } catch {
    /* storage unavailable */
  }
  useSync.setState({ localOnly: v });
}

/* ------------------------------------------------------------------ */
/* Sync bookkeeping kept on the device                                 */
/* ------------------------------------------------------------------ */

interface Meta {
  userId: string;
  base: Snapshot;
  settingsBase: string | null;
}

function loadMeta(): Meta | null {
  try {
    const raw = localStorage.getItem(META_KEY);
    return raw ? (JSON.parse(raw) as Meta) : null;
  } catch {
    return null;
  }
}
function saveMeta(m: Meta | null) {
  try {
    if (m) localStorage.setItem(META_KEY, JSON.stringify(m));
    else localStorage.removeItem(META_KEY);
  } catch {
    /* storage unavailable */
  }
}

const collections = (): Collections => {
  const s = useStore.getState();
  return { roles: s.roles, tasks: s.tasks, blocks: s.blocks, suggestion_log: s.suggestionLog };
};
const settingsJson = (s: Settings) => JSON.stringify(s);

/* ------------------------------------------------------------------ */
/* Network                                                             */
/* ------------------------------------------------------------------ */

const PAGE = 1000;

async function fetchAll(client: SupabaseClient, table: string): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await client.from(table).select('*').order('id').range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

async function fetchRemote(client: SupabaseClient): Promise<{ data: Collections; settings: Partial<Settings> | undefined }> {
  const [roles, tasks, blocks, log, settings] = await Promise.all([
    fetchAll(client, 'roles'),
    fetchAll(client, 'tasks'),
    fetchAll(client, 'blocks'),
    fetchAll(client, 'suggestion_log'),
    client.from('user_settings').select('settings').maybeSingle(),
  ]);
  if (settings.error) throw settings.error;
  return {
    data: ordered(
      {
        roles: roles.map(fromRow.roles),
        tasks: tasks.map(fromRow.tasks),
        blocks: blocks.map(fromRow.blocks),
        suggestion_log: log.map(fromRow.suggestion_log),
      },
      roles as { id: string; position?: number }[],
    ),
    settings: settingsFromRow(settings.data as { settings: Partial<Settings> } | null),
  };
}

/** Sends local changes since `meta.base`. Returns the new base. */
async function pushChanges(client: SupabaseClient, meta: Meta): Promise<Meta> {
  const local = collections();
  const current = snapshot(local);
  const changes = diff(meta.base, current);
  for (const t of TABLES) {
    const ids = new Set(changes.upserts[t]);
    if (ids.size) {
      const rows = (local[t] as { id: string }[])
        .map((x, i) => [x, i] as const)
        .filter(([x]) => ids.has(x.id))
        .map(([x, i]) => (toRow[t] as (y: unknown, i: number) => object)(x, i));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await client.from(t).upsert(rows.slice(i, i + 500), { onConflict: 'user_id,id' });
        if (error) throw error;
      }
    }
    const del = changes.deletes[t];
    for (let i = 0; i < del.length; i += 200) {
      const { error } = await client.from(t).delete().in('id', del.slice(i, i + 200));
      if (error) throw error;
    }
  }
  const settings = useStore.getState().settings;
  const sj = settingsJson(settings);
  if (sj !== meta.settingsBase) {
    const { error } = await client.from('user_settings').upsert({ settings }, { onConflict: 'user_id' });
    if (error) throw error;
  }
  return { ...meta, base: current, settingsBase: sj };
}

/* ------------------------------------------------------------------ */
/* Engine                                                              */
/* ------------------------------------------------------------------ */

let queue: Promise<unknown> = Promise.resolve();
/** Run sync steps one at a time. */
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const next = queue.then(fn, fn);
  queue = next.catch(() => undefined);
  return next;
}

function fail(e: unknown) {
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  const msg = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  useSync.setState({ status: offline || /fetch|network/i.test(msg) ? 'offline' : 'error', error: msg });
}

function countPending(meta: Meta | null) {
  if (!meta) return 0;
  const n = diff(meta.base, snapshot(collections())).count;
  return n + (settingsJson(useStore.getState().settings) !== meta.settingsBase ? 1 : 0);
}

export function pull(): Promise<void> {
  const client = supabase;
  const uid = useSync.getState().session?.user.id;
  if (!client || !uid) return Promise.resolve();
  return serial(async () => {
    useSync.setState({ status: 'syncing' });
    try {
      let meta = loadMeta();
      if (meta && meta.userId !== uid) {
        // Another account used this device: never mix their data in.
        useStore.getState().resetAll();
        meta = null;
      }
      meta ??= { userId: uid, base: emptySnapshot(), settingsBase: null };
      const remote = await fetchRemote(client);
      const merged = merge(meta.base, collections(), remote.data);
      const localSettings = useStore.getState().settings;
      const settingsChangedHere = meta.settingsBase !== null && settingsJson(localSettings) !== meta.settingsBase;
      // First sign-in on a device that was used before without an account: keep its settings.
      const keepLocal = settingsChangedHere || (meta.settingsBase === null && localSettings.onboarded && !remote.settings?.onboarded);
      useStore.getState().replaceData({
        roles: merged.roles,
        tasks: merged.tasks,
        blocks: merged.blocks,
        suggestionLog: merged.suggestion_log,
        settings: keepLocal ? localSettings : { ...DEFAULT_SETTINGS, ...remote.settings },
      });
      meta = {
        userId: uid,
        base: snapshot(remote.data),
        settingsBase: remote.settings ? settingsJson({ ...DEFAULT_SETTINGS, ...remote.settings }) : null,
      };
      meta = await pushChanges(client, meta);
      saveMeta(meta);
      useSync.setState({ status: 'synced', error: undefined, lastSyncedAt: Date.now(), pending: 0 });
    } catch (e) {
      fail(e);
    }
  });
}

export function push(): Promise<void> {
  const client = supabase;
  const uid = useSync.getState().session?.user.id;
  if (!client || !uid) return Promise.resolve();
  return serial(async () => {
    const meta = loadMeta();
    // Not pulled yet for this account: a pull pushes too.
    if (!meta || meta.userId !== uid) return;
    if (countPending(meta) === 0) return;
    useSync.setState({ status: 'syncing' });
    try {
      saveMeta(await pushChanges(client, meta));
      useSync.setState({ status: 'synced', error: undefined, lastSyncedAt: Date.now(), pending: 0 });
    } catch (e) {
      useSync.setState({ pending: countPending(meta) });
      fail(e);
    }
  });
}

let started = false;

/** Call once at startup. */
export function startSync() {
  const client = supabase;
  if (!client || started) return;
  started = true;

  client.auth.getSession().then(({ data }) => {
    useSync.setState({ session: data.session, ready: true });
    if (data.session) pull();
  });
  client.auth.onAuthStateChange((event, session) => {
    const prev = useSync.getState().session;
    useSync.setState({ session, ready: true });
    if (event === 'SIGNED_IN' && session && prev?.user.id !== session.user.id) {
      setLocalOnly(false);
      pull();
    }
    if (event === 'SIGNED_OUT') useSync.setState({ status: 'off' });
  });

  // Push shortly after local changes.
  let timer: ReturnType<typeof setTimeout> | undefined;
  useStore.subscribe((s, prev) => {
    if (s.roles === prev.roles && s.tasks === prev.tasks && s.blocks === prev.blocks && s.suggestionLog === prev.suggestionLog && s.settings === prev.settings) return;
    if (!useSync.getState().session) return;
    useSync.setState({ pending: countPending(loadMeta()) });
    clearTimeout(timer);
    timer = setTimeout(push, 800);
  });

  window.addEventListener('online', () => pull());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && pull());
  setInterval(() => document.visibilityState === 'visible' && pull(), 60_000);
}

/* ------------------------------------------------------------------ */
/* Account actions                                                     */
/* ------------------------------------------------------------------ */

/** Signs out and removes this account's data from the device (shared phones and computers). */
export async function signOut() {
  if (!supabase) return;
  await push().catch(() => undefined);
  await supabase.auth.signOut();
  saveMeta(null);
  useStore.getState().resetAll();
}

export async function deleteAccount(): Promise<string | null> {
  if (!supabase) return 'אין חיבור לשרת';
  const { error } = await supabase.rpc('delete_own_account');
  if (error) return error.message;
  await supabase.auth.signOut();
  saveMeta(null);
  useStore.getState().resetAll();
  return null;
}
