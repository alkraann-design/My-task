/**
 * Local-first sync bookkeeping, as pure functions.
 *
 * `base` is the last state both sides agreed on (what the server had after the
 * last successful push or pull). Comparing the device's current state with
 * `base` tells what changed here; comparing the server's state with `base`
 * tells what changed elsewhere.
 */
import { TABLES, toRow, type Collections, type Table } from './mapping';

/** Rows in their database form, keyed by id, per table. */
export type Snapshot = { [K in Table]: Record<string, string> };

export const emptySnapshot = (): Snapshot => ({ roles: {}, tasks: {}, blocks: {}, suggestion_log: {} });

/** Stable JSON of a row, so equal rows compare equal regardless of key order. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

export function snapshot(c: Collections): Snapshot {
  const out = emptySnapshot();
  for (const t of TABLES) {
    (c[t] as { id: string }[]).forEach((x, i) => {
      out[t][x.id] = stable((toRow[t] as (y: unknown, i: number) => unknown)(x, i));
    });
  }
  return out;
}

export interface Changes {
  upserts: { [K in Table]: string[] };
  deletes: { [K in Table]: string[] };
  count: number;
}

/** What changed from `base` to `current`. */
export function diff(base: Snapshot, current: Snapshot): Changes {
  const upserts = { roles: [], tasks: [], blocks: [], suggestion_log: [] } as Changes['upserts'];
  const deletes = { roles: [], tasks: [], blocks: [], suggestion_log: [] } as Changes['deletes'];
  let count = 0;
  for (const t of TABLES) {
    for (const [id, row] of Object.entries(current[t])) {
      if (base[t][id] !== row) {
        upserts[t].push(id);
        count++;
      }
    }
    for (const id of Object.keys(base[t])) {
      if (!(id in current[t])) {
        deletes[t].push(id);
        count++;
      }
    }
  }
  return { upserts, deletes, count };
}

/**
 * Three-way merge of a pull. Server changes win, except for rows this device
 * changed or deleted and hasn't pushed yet: those keep the local version.
 */
export function merge(base: Snapshot, local: Collections, remote: Collections): Collections {
  const localSnap = snapshot(local);
  const pending = diff(base, localSnap);
  const out = {} as Collections;
  for (const t of TABLES) {
    const localById = new Map((local[t] as { id: string }[]).map((x) => [x.id, x]));
    const changedHere = new Set(pending.upserts[t]);
    const deletedHere = new Set(pending.deletes[t]);
    const rows: { id: string }[] = [];
    const seen = new Set<string>();
    for (const r of remote[t] as { id: string }[]) {
      seen.add(r.id);
      if (deletedHere.has(r.id)) continue;
      rows.push(changedHere.has(r.id) ? localById.get(r.id)! : r);
    }
    // Created here and not on the server yet.
    for (const id of changedHere) if (!seen.has(id)) rows.push(localById.get(id)!);
    (out as Record<Table, unknown[]>)[t] = rows;
  }
  return out;
}
