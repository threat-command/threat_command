// Owner: 2050 (Argent Hush pulse, docs/components/silence.md). The Hush's `silence` power: pressed, it silences every enemy object within `radius` of the Hush for `seconds`.
// A silenced object has the `silenced` status, which does two things:
//   - the ability gate (commands/availability.ts `buttonStatus`) refuses it a start of a unit ability (a `specialPower` of an `Ability_` power, tap, latch, hijack, sabotage);
//   - an `aura` node that is silenced projects nothing (combat/aura.ts: its sweep, `auraCovers` and `statusAuraCovers` skip it).
// Abilities already running finish, and weapons, movement, production, stealth, point defence and the player's own powers (the `Power_` ones fired from a building's bar) are not touched.
//
// Two parts, as the Flashover does (combat/flashover.ts):
//   - the ledger (`SilenceLedger`, one per game, held on the combat runtime): `{ target, until }` for each silence that is up now. The combat step (scheduler step 6) ends a silence
//     at its tick: it clears the status and sweeps the auras at once, so the aura comes back on the tick its silence ends. A silence whose target is gone or dead is dropped.
//     The ledger is saved with the runtime and hashed only while it holds a silence, so a world that never presses the pulse hashes as before.
//   - the `silence` component (the power): an object power served by `specialPower` with no target. Its verdict is the caster being free (not contained, not dead, finished); a refused press
//     starts nothing and does not start the reload. The press itself emits one `specialPowerFired` event, as every power does.
//
// No random draw. Marks keep the order they were made in and the scan runs in the world's own object order.

import type { SilenceConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, PowerSlot, PowerTarget, SimObject, Sleep, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { hasStatus, setStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { sweepAllAuras } from './aura';
import { rescanHeraldFields } from '../upkeep/heraldField';
import { moduleKey } from './slots';

/** A silence starting or ending changes at once the auras it reaches and the Herald fields it covers (a silenced Herald's field is off). */
function sweepSilenceEffects(world: World): void {
  sweepAllAuras(world);
  rescanHeraldFields(world, null);
}

interface Silence { target: ObjectId; until: number }

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

export class SilenceLedger {
  /** In the order the silences were made. */
  private marks: Silence[] = [];

  get size(): number {
    return this.marks.length;
  }

  /** Silences `target` until `until` (a later end wins; an earlier one is ignored). Sets the status now. */
  add(target: SimObject, until: number): void {
    const found = this.marks.find((m) => m.target === target.id);
    if (found !== undefined) {
      if (until > found.until) found.until = until;
    } else {
      this.marks.push({ target: target.id, until });
    }
    setStatus(target.status, 'silenced', true);
  }

  /** Ends the silences whose time is over and drops those of an object that is gone or dead (the combat step, scheduler step 6). A silence that ends sweeps the auras at once. */
  step(world: World): void {
    if (this.marks.length === 0) return;
    let ended = false;
    const keep: Silence[] = [];
    for (const m of this.marks) {
      const t = world.get(m.target);
      if (t === undefined || dead(t)) continue;
      if (m.until <= world.tick) {
        setStatus(t.status, 'silenced', false);
        ended = true;
        continue;
      }
      keep.push(m);
    }
    this.marks = keep;
    if (ended) sweepSilenceEffects(world);
  }

  /** The tick each silence up now ends, by target: view data for the snapshot's silence byte (`silenceSecondsLeft`), read only, outside the hash. */
  untilByTarget(): Map<ObjectId, number> {
    return new Map(this.marks.map((m) => [m.target, m.until]));
  }

  writeHash(h: HashWriter): void {
    if (this.marks.length === 0) return;
    h.u32(this.marks.length);
    for (const m of this.marks) {
      h.u32(m.target);
      h.u32(m.until);
    }
  }
}

/**
 * The snapshot's silence byte (v12) and the control bar's "Silenced" countdown: the whole seconds left of a silence that ends at `until`, rounded up (1..255), or 0 when there is none
 * or it is over. View data: nothing in the world reads it.
 */
export function silenceSecondsLeft(until: number | undefined, tick: number): number {
  if (until === undefined || until <= tick) return 0;
  return Math.min(255, Math.ceil((until - tick) / TICKS_PER_SECOND));
}

/** The ledger of the world's combat service, or undefined when the world has a stand-in combat service without one. */
export function silencesOf(world: World): SilenceLedger | undefined {
  return (world.services.combat as { runtime?: { silences?: SilenceLedger } } | undefined)?.runtime?.silences;
}

/**
 * Silences every enemy object of `source`'s side within `radius` of it (2D, squared distances) for `ticks` ticks, the ones that are not dead. Returns how many were silenced.
 * The auras are swept once after the lot, so a node the pulse silenced stops at once.
 */
export function silenceFrom(world: World, source: SimObject, radius: number, ticks: number): number {
  const ledger = silencesOf(world);
  if (ledger === undefined) return 0;
  const r2 = radius * radius;
  const until = world.tick + Math.max(1, ticks);
  let n = 0;
  for (const o of world.objects()) {
    if (world.relationship(source.owner, o.owner) !== 'enemies' || dead(o)) continue;
    const dx = o.pos.x - source.pos.x;
    const dy = o.pos.y - source.pos.y;
    if (dx * dx + dy * dy > r2) continue;
    ledger.add(o, until);
    n++;
  }
  if (n > 0) sweepSilenceEffects(world);
  return n;
}

/** The silence component of an object, or undefined. */
export function silenceOf(o: SimObject): SilenceBody | undefined {
  return o.components.find((c): c is SilenceBody => c.type === 'silence');
}

export class SilenceBody implements Component, SpecialPowerUpdate {
  readonly type = 'silence';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: SilenceConfig, private readonly world: World) {}

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** The verdict the sim, the control bar and the AI share: the caster must be free, finished and alive. The pulse needs no target. */
  targetVerdict(_power: string, _target: PowerTarget): CommandRejectReason | null {
    const { obj } = this;
    if (obj.containedBy !== null || dead(obj) || hasStatus(obj.status, 'underConstruction')) return 'invalidTarget';
    return null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj, cfg } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    silenceFrom(world, obj, cfg.radius, Math.round(cfg.seconds * TICKS_PER_SECOND));
    world.powers.slotsOf(obj).find((s: PowerSlot) => s.def.id === power)?.markTriggered();
    return true;
  }

  update(): Sleep { return SLEEP_FOREVER; }

  onDie(_ctx: Ctx, _info: DeathInfo): void { /* a silence outlives its caster: it is the target's for its seconds */ }

  writeHash(_h: HashWriter): void { /* stateless: the ledger is the combat runtime's */ }
}

export const silenceFactory: ComponentFactory = {
  type: 'silence',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new SilenceBody(moduleKey(obj, ctx, 'silence'), obj, config as SilenceConfig, ctx.world);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
};

export const silenceFactories: readonly ComponentFactory[] = [silenceFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts). The ledger's silences are its own state and are saved; the component holds none.
persistClasses(SilenceLedger, SilenceBody);
