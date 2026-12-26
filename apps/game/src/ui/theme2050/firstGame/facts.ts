// Reads the game for the coach (docs/plans/first-game.md section 3): the latest snapshot's objects, the selection and the events since the last read become `CoachFacts`. Pure; the live
// client and the headless test feed it the same way. Events accumulate into latched counters in the tracker; everything else is read fresh each time.
import type { SimEvent } from '@threat-command/sim';
import { TEMPLATE } from './model';
import type { CoachFacts, Pt } from './model';

/** The part of a snapshot `Pose` (sim/snapshotStore.ts) the coach reads. */
export interface PoseLike { template: string; owner: number; construction: number; dead?: boolean; x: number; y: number }

/** `Pose.construction` of a finished building (`CONSTRUCTION_COMPLETE`). */
const COMPLETE = -1;

export interface FactsInput {
  /** The current snapshot's objects, and the one before it (an object that left the snapshot still has an owner there). */
  cur: ReadonlyMap<number, PoseLike>;
  prev?: ReadonlyMap<number, PoseLike>;
  selected: ReadonlySet<number>;
  outcome: 'victory' | 'defeat' | null;
  /** The events since the last read. */
  events: readonly SimEvent[];
  /** The player clicked Start on the welcome card. */
  welcomed: boolean;
  /** The local player's index (1). */
  local: number;
  /** The enemy's start position on the map, or null. */
  enemyStart: Pt | null;
  /** Templates of the map's supply docks. */
  supplyTemplates: ReadonlySet<string>;
  /** Templates whose survival keeps a player in the game (the ruleset's structures flagged `mpCountForVictory`, and caravans). Absent: the enemy ring stays on the enemy start. */
  victoryTemplates?: ReadonlySet<string>;
}

const dist2 = (a: Pt, b: Pt): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export class FactsTracker {
  private deliveries = 0;
  private kills = 0;

  /** Reads the game: adds the events to the latched counters and returns the facts. */
  facts(i: FactsInput): CoachFacts {
    const ownerOf = (id: number): number | undefined => i.cur.get(id)?.owner ?? i.prev?.get(id)?.owner;
    for (const e of i.events) {
      if (e.type === 'supplyDelivered') { if (ownerOf(e.center) === i.local) this.deliveries++; }
      else if (e.type === 'objectDied' && e.killer !== null) {
        const victim = ownerOf(e.victim);
        if (victim !== undefined && victim !== i.local && victim > 0 && ownerOf(e.killer) === i.local) this.kills++;
      }
    }
    const mine = (p: PoseLike): boolean => p.owner === i.local && p.dead !== true;
    const count = { fusionPlants: 0, depots: 0, musterPoints: 0, soldiers: 0 };
    const first: Record<'hub' | 'mason' | 'ferry' | 'musterPoint', Pt | null> = { hub: null, mason: null, ferry: null, musterPoint: null };
    const docks: Pt[] = [];
    const army: Pt[] = [];
    const targets: Pt[] = [];
    for (const p of i.cur.values()) {
      if (i.supplyTemplates.has(p.template)) { docks.push({ x: p.x, y: p.y }); continue; }
      if (i.victoryTemplates?.has(p.template) === true && p.owner > 0 && p.owner !== i.local && p.dead !== true) targets.push({ x: p.x, y: p.y });
      if (!mine(p)) continue;
      const at = { x: p.x, y: p.y };
      const built = p.construction === COMPLETE;
      switch (p.template) {
        case TEMPLATE.fusionPlant: if (built) count.fusionPlants++; break;
        case TEMPLATE.depot: if (built) count.depots++; break;
        case TEMPLATE.musterPoint: if (built) { count.musterPoints++; first.musterPoint ??= at; } break;
        case TEMPLATE.warden: case TEMPLATE.lancer: count.soldiers++; army.push(at); break;
        case TEMPLATE.hub: first.hub ??= at; break;
        case TEMPLATE.mason: first.mason ??= at; break;
        case TEMPLATE.ferry: first.ferry ??= at; break;
        default: break;
      }
    }
    const hub = first.hub;
    const dock = docks.length === 0 ? null : hub === null ? docks[0] as Pt : docks.reduce((a, b) => (dist2(b, hub) < dist2(a, hub) ? b : a));
    // the enemy building to attack next: the surviving one nearest the army (else nearest my Hub); with none known, the enemy start
    const from = army.length > 0 ? { x: army.reduce((n, q) => n + q.x, 0) / army.length, y: army.reduce((n, q) => n + q.y, 0) / army.length } : hub;
    const target = targets.length === 0 ? null : from === null ? targets[0] as Pt : targets.reduce((a, b) => (dist2(b, from) < dist2(a, from) ? b : a));
    const selected = new Set<string>();
    for (const id of i.selected) { const p = i.cur.get(id); if (p !== undefined && mine(p)) selected.add(p.template); }
    return {
      welcomed: i.welcomed, selected, ...count, deliveries: this.deliveries, kills: this.kills, outcome: i.outcome,
      at: { mason: first.mason, ferry: first.ferry, musterPoint: first.musterPoint, dock, enemy: target ?? i.enemyStart },
      enemyTarget: target !== null,
    };
  }
}
