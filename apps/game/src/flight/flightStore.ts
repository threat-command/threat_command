// Owner: render. Where the flight recorder keeps its record between page loads, so a tab crash ("Aw, Snap"), a killed browser or a reload does not take the evidence with it:
// IndexedDB (`gen-flight`) for the record, and one small localStorage key (read synchronously, written in `pagehide`) for whether the page said goodbye. Both are best effort: a browser
// that refuses either (a private window) runs the recorder without persistence.
import type { FlightSnapshot } from '@threat-command/client/report/model';

export type SessionState = 'running' | 'hidden' | 'closed';

export interface PersistedSession {
  sessionId: string;
  /** Wall clock, ms. */
  startedAtMs: number;
  savedAtMs: number;
  state: SessionState;
  /** A report carrying this page's flight record has been sent or queued. */
  reported: boolean;
  /** A later page's report carried this record as `previousSession`. */
  delivered: boolean;
  flight: FlightSnapshot;
}

export interface FlightStore {
  put(rec: PersistedSession): Promise<void>;
  all(): Promise<PersistedSession[]>;
  remove(sessionId: string): Promise<void>;
}

const DB_NAME = 'gen-flight';
const STORE = 'sessions';

const wrapReq = <T>(r: IDBRequest<T>): Promise<T> => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error ?? new Error('IndexedDB request failed')); });

export class IdbFlightStore implements FlightStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'sessionId' }); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error ?? new Error('IndexedDB open failed'));
      r.onblocked = () => rej(new Error('IndexedDB open blocked'));
    });
    return this.db;
  }

  async put(rec: PersistedSession): Promise<void> {
    const db = await this.open();
    await wrapReq(db.transaction(STORE, 'readwrite').objectStore(STORE).put(rec));
  }

  async all(): Promise<PersistedSession[]> {
    const db = await this.open();
    return wrapReq(db.transaction(STORE, 'readonly').objectStore(STORE).getAll() as IDBRequest<PersistedSession[]>);
  }

  async remove(sessionId: string): Promise<void> {
    const db = await this.open();
    await wrapReq(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(sessionId));
  }
}

/** A store held in memory (tests, and the fallback when IndexedDB is not there). */
export class MemoryFlightStore implements FlightStore {
  readonly rows = new Map<string, PersistedSession>();
  async put(rec: PersistedSession): Promise<void> { this.rows.set(rec.sessionId, structuredClone(rec)); }
  async all(): Promise<PersistedSession[]> { return [...this.rows.values()].map((r) => structuredClone(r)); }
  async remove(sessionId: string): Promise<void> { this.rows.delete(sessionId); }
}

/** The one synchronous fact: what this page last said about itself. */
export interface StateMarker { sessionId: string; state: SessionState; atMs: number }

export interface MarkerStore {
  read(): StateMarker | null;
  write(m: StateMarker): void;
}

const MARKER_KEY = 'gen-flight-state';

export function localMarkerStore(ls: Pick<Storage, 'getItem' | 'setItem'> | null): MarkerStore {
  return {
    read(): StateMarker | null {
      try {
        const m = JSON.parse(ls?.getItem(MARKER_KEY) ?? 'null') as StateMarker | null;
        return m !== null && typeof m.sessionId === 'string' ? m : null;
      } catch { return null; }
    },
    write(m: StateMarker): void { try { ls?.setItem(MARKER_KEY, JSON.stringify(m)); } catch { /* storage refused */ } },
  };
}
