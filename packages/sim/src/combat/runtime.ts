// Owner: WP-C. The shared state every combat factory closes over: the data tables, the delayed-damage queue and
// the world binding. `createCombat` builds one per game; the `Combat` service it returns is the same object the
// world calls at scheduler step 6.

import type { Combat, HashWriter, ObjectId, Targeting, Vec3, World } from '../contracts';
import type { CombatData } from './data';
import { DelayedDamageQueue } from './delayedDamage';
import { dealWeaponDamage } from './radiusDamage';
import { emitWeaponDetonated } from './detonation';
import { HackLedger } from './hackLedger';
import { ClaimBoard } from './claims';
import { OverrideLedger } from './override';
import { TetherLedger } from './tether';
import { FlashoverLedger } from './flashover';
import { AuditLedger } from './audit';
import { SilenceLedger } from './silence';
import { HistoricDamageLog } from './historicBonus';
import { SubdualTracker } from './subdual';
import { TimedDisableTable } from './timedDisable';

/** The delayed shots whose `weaponDetonated` carries the point the damage was centred on (the victim's position when it landed) rather than the point stored at the shot: the Misfire Cannon's two shells. */
const DAMAGE_CENTRE_REPORTED: ReadonlySet<string> = new Set(['u2050.Weapon_ObjMisfireShell', 'u2050.Weapon_ObjAccurateShell']);

/**
 * The point a cannon shell's `weaponDetonated` names: the victim's position when it landed (`live`), unless that would tell a player where a unit is that the player cannot see, else the point stored at
 * the shot (`stored`). The damage lands on the victim either way. A viewer is told the blast when (as `ui/events.ts` filters it) it is the firer's owner, or its vision of the cell is clear, or the cell is fogged on
 * an open map. The firer's owner is told wherever the blast lands, so it must see the victim (`sightOf` visible) for the live point; any other viewer who is told must not have the victim hidden (stealthed,
 * undetected, or inside a transport) from it. An unheld cannon has no owner, so only the second rule applies.
 */
function reportedCentre(world: World, ownerOfFirer: number | null, victimId: ObjectId | null, live: Vec3, stored: Vec3): Vec3 {
  const victim = victimId === null ? undefined : world.get(victimId);
  if (victim === undefined) return stored;
  const v = world.vision;
  const open = world.gameData.vision.mode === 'open';
  const cx = Math.floor(live.x / v.cellSize);
  const cy = Math.floor(live.y / v.cellSize);
  for (let p = 1; p < world.players.length; p++) {
    const sight = v.sightOf(p, victim);
    if (sight === 'visible') continue;
    if (p === ownerOfFirer) return stored;
    const cell = v.cell(p, cx, cy);
    if (sight === 'hidden' && (cell === 'clear' || (cell === 'fogged' && open))) return stored;
  }
  return live;
}

export interface CombatRuntime {
  readonly data: CombatData;
  readonly queue: DelayedDamageQueue;
  /** Milestone 6b (WP-C): the disables that end at a tick (`combat/timedDisable.ts`). */
  readonly disables: TimedDisableTable;
  /** 2050 (hacking, docs/components/hack-power.md): the hacks whose outage has not ended, for the `hackEnded` event (`combat/hackLedger.ts`). */
  readonly hacks: HackLedger;
  /** 2050 (the Wraith's Override, docs/components/blink-override.md): the objects turned to another player for a while, and when each goes back (`combat/override.ts`). */
  readonly overrides: OverrideLedger;
  /** 2050 (the Kiln Levy's hold-to-claim, docs/components/hold-to-claim.md): the neutral structures being claimed and how far each has got (`combat/claims.ts`). */
  readonly claims: ClaimBoard;
  /** 2050 (the Breaker's harpoon, docs/components/tether.md): the links from a source to an enemy target that are up now (`combat/tether.ts`). */
  readonly tethers: TetherLedger;
  /** 2050 (the Vesper's Flashover, docs/components/flashover.md): the objects marked now, whose attackers build no heat (`combat/flashover.ts`). */
  readonly flashovers: FlashoverLedger;
  /** 2050 (the Audit's mark, docs/skins/2050/null-directive.md): the objects marked now, whose damage from the marking player rises (`combat/audit.ts`). */
  readonly audits: AuditLedger;
  /** 2050 (the Argent Hush pulse, docs/components/silence.md): the objects silenced now, whose unit abilities and auras stop (`combat/silence.ts`). */
  readonly silences: SilenceLedger;
  /** Milestone 6b (WP-C): subdual heal countdowns and timed statuses (`combat/subdual.ts`). */
  readonly subdual: SubdualTracker;
  /** The blasts of historic-bonus weapons that can still count toward their bonus weapon (`combat/historicBonus.ts`). */
  readonly historic: HistoricDamageLog;
  /** The bound world. Throws before the first object is created (bind happens in every factory's `create`). */
  world(): World;
  bind(world: World): void;
}

/** The `Combat` service: step 6 deals the delayed damage that is due; `targeting` answers `Targeting.find`. */
export interface CombatService extends Combat {
  /** Binds the world explicitly (factories bind on first use, so calling this is optional). */
  bind(world: World): void;
  readonly runtime: CombatRuntime;
}

export function createRuntime(data: CombatData): CombatRuntime {
  // persist: setup - the world the combat runtime belongs to, bound when the world is made
  let bound: World | null = null;
  return {
    data,
    queue: new DelayedDamageQueue(),
    disables: new TimedDisableTable(),
    hacks: new HackLedger(),
    overrides: new OverrideLedger(),
    claims: new ClaimBoard(),
    tethers: new TetherLedger(),
    flashovers: new FlashoverLedger(),
    audits: new AuditLedger(),
    silences: new SilenceLedger(),
    subdual: new SubdualTracker(),
    historic: new HistoricDamageLog(),
    world(): World {
      if (bound === null) throw new Error('combat: no world bound yet (create an object or call service.bind(world) first)');
      return bound;
    },
    bind(world: World): void {
      bound = world;
    },
  };
}

export function createService(rt: CombatRuntime, targeting: Targeting): CombatService {
  return {
    targeting,
    runtime: rt,
    bind: (w) => rt.bind(w),
    step(): void {
      if (rt.disables.size > 0) rt.disables.step(rt.world());
      if (rt.hacks.size > 0) rt.hacks.step(rt.world());
      if (rt.overrides.size > 0) rt.overrides.step(rt.world());
      if (rt.claims.size > 0) rt.claims.step(rt.world());
      if (rt.tethers.size > 0) rt.tethers.step(rt.world());
      if (rt.flashovers.size > 0) rt.flashovers.step(rt.world());
      if (rt.audits.size > 0) rt.audits.step(rt.world());
      if (rt.silences.size > 0) rt.silences.step(rt.world());
      if (rt.subdual.size > 0) rt.subdual.step(rt.world());
      if (rt.queue.size === 0) return;
      const world = rt.world();
      for (const p of rt.queue.takeDue(world.tick)) {
        const weapon = rt.data.weapon(p.weaponId);
        if (weapon === undefined) continue;
        const centre = dealWeaponDamage(world, {
          weapon,
          bonus: p.bonus,
          sourceId: p.sourceId,
          sourcePlayer: p.sourcePlayer,
          victimId: p.victimId,
          pos: p.pos,
          selfIds: p.selfIds,
        });
        // 2050 (docs/components/objective.md): the cannon's shells land on the victim wherever it is by then, and the event says where, so the client draws the blast there. The stored point is
        // where the victim stood at the shot: it stays the answer when the victim is gone. Every other weapon reports the stored point, as it always did.
        const source = p.sourceId === null ? undefined : world.get(p.sourceId);
        emitWeaponDetonated(world, weapon.id, p.sourceId, DAMAGE_CENTRE_REPORTED.has(weapon.id) && centre !== null ? reportedCentre(world, source?.owner ?? p.sourcePlayer, p.victimId, centre, p.pos) : p.pos);
      }
    },
    transferAttackers(from, to): number {
      // EA walks every object with an AI (`RebuildHoleExposeDie::onDie`, `Object::onDie`): whoever attacks `from` attacks `to` instead
      let moved = 0;
      for (const o of rt.world().objects()) {
        const ai = o.slots.ai;
        if (ai?.transferAttack === undefined) continue;
        const victim = ai.currentVictim?.() ?? null;
        const goal = ai.goal();
        const attacking = (victim !== null && victim.kind === 'object' && victim.id === from) || ((goal.kind === 'attackObject' || goal.kind === 'guardObject') && goal.target === from);
        ai.transferAttack(from, to);
        if (attacking) moved++;
      }
      return moved;
    },
    writeHash(h: HashWriter): void {
      rt.queue.writeHash(h);
      rt.disables.writeHash(h);
      rt.hacks.writeHash(h);
      rt.overrides.writeHash(h);
      rt.claims.writeHash(h);
      rt.tethers.writeHash(h);
      rt.flashovers.writeHash(h);
      rt.audits.writeHash(h); // writes nothing while no mark is up
      rt.silences.writeHash(h);
      rt.subdual.writeHash(h);
      if (rt.historic.size > 0) rt.historic.writeHash(h); // only once a historic-bonus weapon has blasted, so other worlds hash as before
    },
  };
}
