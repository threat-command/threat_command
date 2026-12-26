// The end-of-game screen's numbers (Milestone 6 plan 7.4 item 5), counted from the sim's events: per player, units and structures built, lost and killed, and
// money earned. Pure: the worker feeds it the whole event stream (before the viewer filter, so the screen can show the other side too once the game is over),
// the screen reads `result()`. Kinds come from a callback so the tracker knows no ruleset.
import type { SimEvent } from '@threat-command/sim';

export interface PlayerStats {
  unitsBuilt: number;
  unitsLost: number;
  unitsKilled: number;
  structuresBuilt: number;
  structuresLost: number;
  structuresKilled: number;
  /** Supply deliveries and crates, not refunds or cheats. */
  moneyEarned: number;
  /** End result only, never part of the numeric counters or of the world. */
  mvp?: UnitRecord & { name: string };
}

export const emptyStats = (): PlayerStats => ({ unitsBuilt: 0, unitsLost: 0, unitsKilled: 0, structuresBuilt: 0, structuresLost: 0, structuresKilled: 0, moneyEarned: 0 });

type Class = 'unit' | 'structure' | 'other';

/** `kinds` of a template are the engine's: infantry, vehicle, aircraft, hero and boat are units, structure is a structure; projectiles and the rest count for nothing. */
export function classOf(kinds: readonly string[]): Class {
  if (kinds.includes('projectile') || kinds.includes('inert') || kinds.includes('crate')) return 'other';
  if (kinds.includes('structure')) return 'structure';
  return kinds.some((k) => k === 'infantry' || k === 'vehicle' || k === 'aircraft' || k === 'hero' || k === 'boat') ? 'unit' : 'other';
}

type Seen = { owner: number; cls: Class; template?: string };
export interface UnitRecord { id: number; template: string; units: number; structures: number }
type Credits = Map<number, Map<number, UnitRecord>>;
type StatsSnapshot = {
  players: [number, PlayerStats][];
  seen: [number, Seen][];
  credits?: [number, UnitRecord[]][];
};

export class StatsTracker {
  private readonly players = new Map<number, PlayerStats>();
  private readonly seen = new Map<number, Seen>();
  // Split by owner at the time of the kill: a capture doesn't transfer the former owner's record.
  private readonly credits: Credits = new Map();

  constructor(
    private readonly kindsOf: (template: string) => readonly string[],
    private readonly relation: (a: number, b: number) => 'allies' | 'enemies' | 'neutral' = () => 'enemies',
    private readonly unitLabels?: ReadonlyMap<string, string>,
  ) {}

  get tracksUnits(): boolean { return this.unitLabels !== undefined; }

  private of(p: number): PlayerStats {
    let s = this.players.get(p);
    if (s === undefined) { s = emptyStats(); this.players.set(p, s); }
    return s;
  }

  ingest(events: readonly SimEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'objectCreated': {
          const cls = classOf(this.kindsOf(e.template));
          this.seen.set(e.id, this.tracksUnits && cls === 'unit' ? { owner: e.owner, cls, template: e.template } : { owner: e.owner, cls });
          break;
        }
        case 'ownerChanged': {
          const o = this.seen.get(e.id);
          if (this.unitLabels && o) o.owner = e.to;
          break;
        }
        case 'unitProduced': {
          const o = this.seen.get(e.id);
          if (o !== undefined && o.cls === 'unit') this.of(o.owner).unitsBuilt++;
          break;
        }
        case 'constructionCompleted': {
          // a structure finished by a dozer (or any builder); the start buildings are created complete and never reach here
          const o = this.seen.get(e.id);
          if (o !== undefined && o.cls === 'structure' && e.builder !== null) this.of(o.owner).structuresBuilt++;
          break;
        }
        case 'objectDied': {
          const v = this.seen.get(e.victim);
          if (v === undefined || v.cls === 'other' || (this.tracksUnits && v.owner === 0)) break;
          const lost = this.of(v.owner);
          if (v.cls === 'unit') lost.unitsLost++; else lost.structuresLost++;
          const k = e.killer === null ? undefined : this.seen.get(e.killer);
          if (k !== undefined && k.owner !== v.owner && this.relation(k.owner, v.owner) === 'enemies') {
            if (this.tracksUnits && (k.owner === 0 || k.cls === 'other')) break;
            const killer = this.of(k.owner);
            if (v.cls === 'unit') killer.unitsKilled++; else killer.structuresKilled++;
            if (k.cls === 'unit' && k.template !== undefined && e.killer !== null) {
              let side = this.credits.get(k.owner);
              if (!side) this.credits.set(k.owner, side = new Map());
              let record = side.get(e.killer);
              if (!record) side.set(e.killer, record = { id: e.killer, template: k.template, units: 0, structures: 0 });
              if (v.cls === 'unit') record.units++; else record.structures++;
            }
          }
          break;
        }
        case 'moneyChanged':
          if (e.delta > 0 && (e.reason === 'supply' || e.reason === 'crate')) this.of(e.player).moneyEarned += e.delta;
          break;
        default:
          break;
      }
    }
  }

  /** Undefined for structures and games without individual records. */
  unitKills(owner: number, id: number): number | undefined {
    const o = this.seen.get(id);
    if (!this.unitLabels || o?.owner !== owner || o.cls !== 'unit') return undefined;
    return this.credits.get(owner)?.get(id)?.units ?? 0;
  }

  // Keep destroyed units in contention, including kills credited after the firer died.
  private bestUnit(player: number): PlayerStats['mvp'] {
    let best: UnitRecord | undefined;
    const side = this.credits.get(player);
    if (!side) return undefined;
    for (const r of side.values()) {
      if (r.units === 0) continue; // structures break ties, not a substitute for a unit kill
      if (!best || r.units > best.units || (r.units === best.units &&
          (r.structures > best.structures || (r.structures === best.structures && r.id < best.id)))) best = r;
    }
    return best && { ...best, name: this.unitLabels?.get(best.template) ?? best.template };
  }

  /** The numbers so far, for every player that appeared, ascending. */
  result(): { player: number; stats: PlayerStats }[] {
    return [...this.players.entries()].sort((a, b) => a[0] - b[0]).map(([player, stats]) => {
      const mvp = this.bestUnit(player);
      return { player, stats: mvp ? { ...stats, mvp } : { ...stats } };
    });
  }

  statsOf(player: number): PlayerStats {
    return { ...(this.players.get(player) ?? emptyStats()) };
  }

  /** Save/load stage 2: what the tracker counted so far, as JSON-safe data (a checkpoint load starts the end-screen numbers from it). */
  snapshot(): StatsSnapshot {
    const result: StatsSnapshot = { players: [...this.players].map(([p, s]) => [p, { ...s }]), seen: [...this.seen].map(([id, o]) => [id, { ...o }]) };
    if (this.unitLabels) result.credits = [...this.credits].map(([p, side]) => [p, [...side.values()].map((r) => ({ ...r }))]);
    return result;
  }

  restore(s: ReturnType<StatsTracker['snapshot']>): void {
    this.credits.clear();
    for (const [p, records] of s.credits ?? []) this.credits.set(p, new Map(records.map((r) => [r.id, { ...r }])));
    this.players.clear();
    this.seen.clear();
    for (const [p, st] of s.players) this.players.set(p, { ...st });
    for (const [id, o] of s.seen) this.seen.set(id, { ...o });
  }
}

/** Game time as m:ss (or h:mm:ss) for a tick count at 30 per second. */
export function gameClock(tick: number): string {
  const total = Math.floor(tick / 30);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export type Outcome = 'victory' | 'defeat';

/** The local player's result once the game is over: a winner, else a defeat (a draw with no winners is a defeat for everybody). */
export function outcomeFor(player: number, winners: readonly number[]): Outcome {
  return winners.includes(player) ? 'victory' : 'defeat';
}
