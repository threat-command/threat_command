// Owner: P0, frozen after it. The effect event bus (docs/plans/milestone-look.md 5.1 "Dispatch", decision L-D4): the viewer's sim events plus the events derived from the snapshot bits.
// Pure: events and poses in, events out. The sim never learns what effect plays; it says what happened, and the skin maps events to FX.
import { CONDITION_WORDS, MODEL_CONDITIONS } from '@threat-command/packs/sim';
import type { SimEvent } from '@threat-command/sim';
import type { LookDerivedEvent, LookEvent, LookEventOf, LookEventType, LookPose } from './contracts';

/** Condition names (bit order) set in `bits` and not in `other`. */
function bitsNotIn(bits: Uint32Array, other: Uint32Array | undefined): string[] {
  const out: string[] = [];
  for (let w = 0; w < CONDITION_WORDS; w++) {
    const a = bits[w] ?? 0;
    const b = other === undefined ? 0 : (other[w] ?? 0);
    let diff = (a & ~b) >>> 0;
    while (diff !== 0) {
      const low = diff & -diff;
      const bit = 31 - Math.clz32(low);
      const name = MODEL_CONDITIONS[w * 32 + bit];
      if (name !== undefined) out.push(name);
      diff = (diff & ~low) >>> 0;
    }
  }
  return out;
}

/**
 * The events the snapshot bits imply between two snapshots, in object id order:
 *   * `look.objectAppeared` for an object new in `cur` (a built structure, a produced unit, an object that came into sight);
 *   * `look.conditionChanged` for an object in both whose model-condition bits differ (`damaged`, `reallyDamaged`, `rubble`, `night`, `moving` ...);
 *   * `look.sightChanged` for an object whose fog ghost state flipped;
 *   * `look.objectVanished` for an object gone from `cur` that no `objectDied` / `objectDestroyed` of `sim` accounts for (it left sight).
 * A ghost, a masked hole and a contained object make no condition events (nothing of them is drawn). Pure and deterministic: no clock, no randomness.
 */
export function deriveLookEvents(tick: number, prev: ReadonlyMap<number, LookPose>, cur: ReadonlyMap<number, LookPose>, sim: readonly SimEvent[]): LookDerivedEvent[] {
  const out: LookDerivedEvent[] = [];
  const goneForGood = new Set<number>();
  for (const e of sim) if (e.type === 'objectDied' || e.type === 'objectDestroyed') goneForGood.add(e.type === 'objectDied' ? e.victim : e.id);
  const ids = [...cur.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const c = cur.get(id)!;
    const p = prev.get(id);
    if (p === undefined) {
      out.push({ type: 'look.objectAppeared', tick, id, template: c.template, owner: c.owner, x: c.x, y: c.y, z: c.z });
      continue;
    }
    if (p.ghost !== c.ghost) out.push({ type: 'look.sightChanged', tick, id, template: c.template, ghost: c.ghost });
    if (c.ghost || c.masked || c.contained) continue;
    const entered = bitsNotIn(c.conditions, p.conditions);
    const left = bitsNotIn(p.conditions, c.conditions);
    if (entered.length > 0 || left.length > 0) out.push({ type: 'look.conditionChanged', tick, id, template: c.template, owner: c.owner, entered, left });
  }
  for (const id of [...prev.keys()].sort((a, b) => a - b)) {
    if (cur.has(id) || goneForGood.has(id)) continue;
    const p = prev.get(id)!;
    out.push({ type: 'look.objectVanished', tick, id, template: p.template, owner: p.owner, x: p.x, y: p.y, z: p.z });
  }
  return out;
}

type Handler<T extends LookEventType> = (event: LookEventOf<T>) => void;

/** Typed publish/subscribe for look events. Handlers run in subscription order; a throwing handler is reported once through `onError` and does not stop the others. */
export class LookBus {
  private readonly handlers = new Map<LookEventType, ((event: never) => void)[]>();
  private readonly any: ((event: LookEvent) => void)[] = [];
  constructor(private readonly onError: (message: string) => void = () => undefined) {}

  /** Subscribes to one event type; returns the unsubscribe function. */
  on<T extends LookEventType>(type: T, handler: Handler<T>): () => void {
    const list = this.handlers.get(type) ?? [];
    const stored = handler as unknown as (event: never) => void;
    list.push(stored);
    this.handlers.set(type, list);
    return () => { const i = list.indexOf(stored); if (i >= 0) list.splice(i, 1); };
  }

  /** Subscribes to every event. */
  onAny(handler: (event: LookEvent) => void): () => void {
    this.any.push(handler);
    return () => { const i = this.any.indexOf(handler); if (i >= 0) this.any.splice(i, 1); };
  }

  emit(event: LookEvent): void {
    for (const h of this.handlers.get(event.type) ?? []) this.run(() => h(event as never));
    for (const h of this.any) this.run(() => h(event));
  }

  private run(fn: () => void): void {
    try { fn(); } catch (e) { this.onError(`look event handler: ${e instanceof Error ? e.message : String(e)}`); }
  }

  /** How many handlers are subscribed (QA). */
  get size(): number { return [...this.handlers.values()].reduce((n, l) => n + l.length, 0) + this.any.length; }
}
