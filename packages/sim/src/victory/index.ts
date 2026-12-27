// Victory and defeat (Milestone 6 plan 3.4 and 7.4). Spec: docs/components/victory.md. Port of EA's `VictoryConditions` as skirmish sets it
// (`VICTORY_NOBUILDINGS`, `GameLogic.cpp:1630`; `VictoryConditions.cpp:147-305`):
//   - a player is defeated when it has no live object that is both a structure and `mpCountForVictory` (a structure under construction
//     counts, a dying or destroyed one does not: `Team::hasAnyBuildings`);
//   - when every player still standing is allied to the first one (EA compares each to the first survivor), the game is over, once,
//     and the survivors are the winners;
//   - a defeated player sees the whole map for good (`revealMapForPlayerPermanently`), its containers are emptied, every object it
//     still owns is killed and its money is zeroed (`Player::killPlayer`).
// Deviation, so sandboxes and unit-test worlds are not "won" on tick 1: only players that have owned a finished counting structure take part.
// A world needs at least two such players before anyone can be defeated or the game can end; a player who never had one cannot lose.
// The checks run in tick step 6b, after delayed damage, so a structure killed in step 6 defeats its owner the same tick.

import { TICKS_PER_SECOND } from '../contracts';
import type { DeathInfo, DominationView, HashWriter, ObjectId, PlayerIndex, SimObject, VictoryCause, VictoryRules, VictoryService, World } from '../contracts';
import { garrisonOf } from '../contain/garrison';
import { hasStatus } from '../core/status';
import { objectiveHolders } from '../objectives';
import { withState } from '../persist/registry';
import { VICTORY_RULES, dominationSide, isHeadquarters } from './rules';

export type VictoryWorld = Pick<World, 'players'> & Partial<Pick<World, 'objects' | 'relationship' | 'tick' | 'emit' | 'kill' | 'vision' | 'changeOwner' | 'content' | 'victoryMode' | 'noRushTicks' | 'missionSpec'>>;

const KILL: DeathInfo = {
  damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null },
  killer: null,
};

const isDead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

/** The rider kind that only the 2050 garrison variants (`u2050.garrison.*`, tools/content/lib/garrisons.ts) admit; no Zero Hour garrison names it. */
const TOWN_RIDER_KIND = 'garrisoner';

/** A 2050 neutral town building: a garrison whose riders are the `garrisoner` line infantry. It belongs to whoever sits in it and is the town's, not the rider's, so it outlives a defeat. */
const isTownGarrison = (o: SimObject): boolean => {
  for (const c of o.template.components) {
    if (c.type !== 'container.garrison') continue;
    const kinds = (c.config as { allowInsideKindOf?: readonly string[] }).allowInsideKindOf;
    return kinds !== undefined && kinds.includes(TOWN_RIDER_KIND);
  }
  return false;
};

/** The kinds of a template whose objects keep a player in the game: a structure that counts, or a Fray Caravan. Shared with the mission director's `standing` (it reads a view, not a `SimObject`). */
export const kindsCountForVictory = (kinds: readonly string[]): boolean => (kinds.includes('structure') || kinds.includes('caravan')) && kinds.includes('mpCountForVictory');

/** True for the objects whose survival keeps a player in the game: a structure that counts, or a Fray Caravan (kind `caravan`, FI-6c-13a: a packed Cache or Hideout). */
export const countsForVictory = (o: SimObject): boolean => o.owner > 0 && kindsCountForVictory(o.template.kinds) && !isDead(o);

/** When several causes end a game in one step, the highest wins (docs/plans/ways-to-win.md section 1). */
const CAUSE_RANK: Record<VictoryCause, number> = { annihilation: 0, decapitation: 1, surrender: 2, domination: 3, mission: 4 };

export function createVictoryService(world: VictoryWorld, rules: VictoryRules = VICTORY_RULES): VictoryService {
  const playerCount = world.players.length;
  const mode = world.victoryMode ?? 'annihilation';
  const holdTicks = rules.dominationHoldSeconds * TICKS_PER_SECOND;
  const st = {
    /** Players that have owned a counting structure: the participants. */
    armed: Array.from({ length: playerCount }, () => false) as boolean[],
    defeated: Array.from({ length: playerCount }, () => false) as boolean[],
    over: false,
    endTick: 0,
    winnerList: [] as PlayerIndex[],
    /** Ways to win: players that gave up (the `surrender` command). They hold nothing from the next step on. */
    surrendered: Array.from({ length: playerCount }, () => false) as boolean[],
    /** Domination: the lowest-index holder of the side holding every objective, 0 when no hold runs, and the tick the hold began. */
    domHolder: 0 as PlayerIndex,
    domSince: 0,
    /** Decapitation with `startingHq`: the id of the one headquarters each player first held, 0 for none. */
    startHq: Array.from({ length: playerCount }, () => 0) as ObjectId[],
  };
  /** Campaign: the winners a `mission.end` named, kept until the step of the same tick ends the game (step 6b). The field `pending` of `st` exists only in between, so a world without a mission saves what it always did. */
  const pendingOf = (): PlayerIndex[] | undefined => (st as { pending?: PlayerIndex[] }).pending;

  const areAllies = (a: PlayerIndex, b: PlayerIndex): boolean =>
    a !== b && world.relationship?.(a, b) === 'allies' && world.relationship?.(b, a) === 'allies';

  /** `Player::killPlayer`: containers emptied, everything the player owns killed, money zero. */
  function killPlayer(p: PlayerIndex, objects: readonly SimObject[]): void {
    // 2050 objectives: a held objective goes back to the neutral player alive (hostile to all again), before everything else the player owns is killed
    for (const o of objects) if (o.owner === p && !isDead(o) && o.template.kinds.includes('objective')) world.changeOwner?.(o, 0, 'revert');
    // 2050 town buildings: an occupied garrison variant goes back to player 0 standing (its riders still die below), so the building empties and can be garrisoned again
    // (its remembered owner is set to 0 too, so the emptying does not hand it back to a player, and the riders killed one at a time cannot hold it either)
    for (const o of objects) {
      if (o.owner !== p || isDead(o) || !isTownGarrison(o)) continue;
      world.changeOwner?.(o, 0, 'revert');
      garrisonOf(o)?.settleOwner(0);
    }
    const mine = objects.filter((o) => o.owner === p && !isDead(o));
    for (const o of mine) o.slots.contain?.evacuate();
    for (const o of mine) if (!isDead(o)) world.kill?.(o.id, KILL);
    const state = world.players[p];
    if (state !== undefined) state.money = 0;
  }

  const standingNow = (p: PlayerIndex): boolean => st.armed[p] === true && !st.defeated[p] && !st.surrendered[p];

  return withState({
    isDefeated: (player: PlayerIndex): boolean => st.defeated[player] === true,
    winners: (): PlayerIndex[] | null => (st.over ? [...st.winnerList] : null),
    declare(winners: readonly PlayerIndex[]): void {
      if (st.over || pendingOf() !== undefined) return;
      (st as { pending?: PlayerIndex[] }).pending = [...winners];
    },
    decides: (player: PlayerIndex): boolean => st.armed[player] === true && st.armed.some((a, p) => a && p !== player),
    surrender(player: PlayerIndex): void {
      if (player <= 0 || player >= playerCount || st.over || st.defeated[player] || st.surrendered[player]) return;
      st.surrendered[player] = true;
    },
    domination(): DominationView | null {
      if (st.domHolder === 0 || st.over) return null;
      const side: PlayerIndex[] = [];
      for (let p = 1; p < playerCount; p++) if (standingNow(p) && (p === st.domHolder || areAllies(st.domHolder, p))) side.push(p);
      return { holder: st.domHolder, side, since: st.domSince, endsAt: st.domSince + holdTicks };
    },
    followReplaced(from: ObjectId, to: ObjectId): void {
      for (let p = 1; p < playerCount; p++) if (st.startHq[p] === from) st.startHq[p] = to;
    },
    step(): void {
      if (world.objects === undefined || world.tick === undefined || world.emit === undefined) return;
      const tick = world.tick;
      const objects = world.objects();
      // persist: transient - who has an object, within one victory check
      const has: boolean[] = Array.from({ length: playerCount }, () => false);
      const hasHq: boolean[] = Array.from({ length: playerCount }, () => false);
      // why a player holds nothing this step, when it is not the plain loss of every building
      const why: (VictoryCause | null)[] = Array.from({ length: playerCount }, () => null);
      const decapitation = mode === 'decapitation';
      const startingHq = decapitation && rules.decapitation === 'startingHq';
      for (const o of objects) {
        if (!countsForVictory(o)) continue;
        has[o.owner] = true;
        // a foundation keeps a participant standing, but does not make one: a player with no base yet (a mission's) does not fall with its first building site
        if (!hasStatus(o.status, 'underConstruction')) st.armed[o.owner] = true;
      }
      if (decapitation) {
        for (const o of objects) {
          if (o.owner <= 0 || o.owner >= playerCount) continue;
          if (startingHq) {
            if (st.startHq[o.owner] === 0 && !isDead(o) && o.template.kinds.includes('commandCenter')) st.startHq[o.owner] = o.id;
            if (o.id === st.startHq[o.owner] && !isDead(o)) hasHq[o.owner] = true;
          } else if (!hasHq[o.owner] && isHeadquarters(world as World, o)) hasHq[o.owner] = true;
        }
        for (let p = 1; p < playerCount; p++) if (!hasHq[p]) { has[p] = false; why[p] = 'decapitation'; }
      }
      for (let p = 1; p < playerCount; p++) if (st.surrendered[p]) { has[p] = false; why[p] = 'surrender'; }
      // Campaign: a `mission.end` this tick. The named players win, every other player still standing is defeated, and the game over carries cause 'mission'.
      const named = pendingOf();
      if (named !== undefined) {
        delete (st as { pending?: PlayerIndex[] }).pending;
        if (!st.over) {
          st.over = true;
          st.endTick = tick;
          st.winnerList = [...named].sort((a, b) => a - b);
          for (let p = 1; p < playerCount; p++) {
            if (!st.armed[p] || st.defeated[p] || named.includes(p)) continue;
            st.defeated[p] = true;
            world.emit({ type: 'playerDefeated', player: p, cause: 'mission' });
            world.vision?.revealAll(p, true);
            killPlayer(p, objects);
          }
          world.emit({ type: 'gameOver', winners: [...st.winnerList], cause: 'mission' });
          return;
        }
      }
      const participants = st.armed.reduce((n, a) => n + (a ? 1 : 0), 0);
      if (participants < 2) return;
      const standing = (p: PlayerIndex): boolean => st.armed[p] === true && !st.defeated[p] && has[p] === true;

      // domination: one side holding every living objective for the whole hold wins; the others fall this step
      let dominated = false;
      if (mode === 'domination' && !st.over) {
        const holders = objectiveHolders(world as World);
        const noRush = world.noRushTicks ?? 0;
        const found = tick < noRush ? null : dominationSide(holders.map((h) => h.owner), playerCount, areAllies, standing);
        if (found === null) st.domHolder = 0;
        else {
          const prev = st.domHolder;
          if (prev === 0 || !(prev === found.holder || areAllies(prev, found.holder))) st.domSince = tick;
          st.domHolder = found.holder;
          if (tick - st.domSince >= holdTicks) {
            dominated = true;
            for (let p = 1; p < playerCount; p++) if (standing(p) && !found.side.includes(p)) { has[p] = false; why[p] = 'domination'; }
          }
        }
      }

      // a single alliance left? (checked once, before the eliminations of this tick are announced, as EA does)
      let announceOver = false;
      // Campaign: with a mission in the world only `declare` ends the game; the defeats below are still applied
      if (!st.over && world.missionSpec === undefined) {
        let first: PlayerIndex | null = null;
        let multiple = false;
        for (let p = 1; p < playerCount; p++) {
          if (!standing(p)) continue;
          if (first === null) first = p;
          else if (!areAllies(first, p)) { multiple = true; break; }
        }
        if (!multiple) {
          st.over = true;
          st.endTick = tick;
          st.winnerList = [];
          for (let p = 1; p < playerCount; p++) if (standing(p)) st.winnerList.push(p);
          announceOver = true;
        }
      }

      let overCause: VictoryCause = 'annihilation';
      for (let p = 1; p < playerCount; p++) {
        if (!st.armed[p] || st.defeated[p] || has[p]) continue;
        const cause = why[p] ?? 'annihilation';
        if (CAUSE_RANK[cause] > CAUSE_RANK[overCause]) overCause = cause;
        st.defeated[p] = true;
        world.emit(cause === 'annihilation' ? { type: 'playerDefeated', player: p } : { type: 'playerDefeated', player: p, cause });
        world.vision?.revealAll(p, true);
        killPlayer(p, objects);
      }
      if (dominated) overCause = 'domination';
      if (announceOver) world.emit(overCause === 'annihilation' ? { type: 'gameOver', winners: [...st.winnerList] } : { type: 'gameOver', winners: [...st.winnerList], cause: overCause });
    },
    writeHash(h: HashWriter): void {
      let armedMask = 0;
      let defeatedMask = 0;
      let surrenderedMask = 0;
      for (let p = 1; p < playerCount; p++) {
        if (st.armed[p]) armedMask |= 1 << p;
        if (st.defeated[p]) defeatedMask |= 1 << p;
        if (st.surrendered[p]) surrenderedMask |= 1 << p;
      }
      h.u32(defeatedMask >>> 0);
      h.u32(armedMask >>> 0);
      h.bool(st.over);
      h.u32(st.endTick);
      h.u32(st.winnerList.length);
      for (const w of st.winnerList) h.u32(w);
      // ways to win: appended behind a tag and only when not at the default, so a game without them hashes as before
      if (surrenderedMask !== 0) { h.u8(0xa1); h.u32(surrenderedMask >>> 0); }
      if (mode === 'domination') { h.u8(0xa2); h.u32(st.domHolder); h.u32(st.domSince); }
      if (mode === 'decapitation' && rules.decapitation === 'startingHq') { h.u8(0xa3); for (let p = 1; p < playerCount; p++) h.u32(st.startHq[p] ?? 0); }
    },
  }, st);
}
