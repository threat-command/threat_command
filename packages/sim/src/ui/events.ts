// The events one viewing player may be told (Milestone 6 plan 6.5 "fairness", 9): the snapshot already leaves hidden enemies out, so the event list
// must not name them either. Pure function of the world after a step; the worker applies it before it posts a tick. Spec: docs/components/vision.md "Events".
//
// Rules, by event type:
//   - events about one object (created, died, fired, damaged, produced, built, docked ...) are kept when the viewer owns that object or can see it
//     now; for an object that is already gone the event is kept when the viewer knew it (`known`: the ids of its last snapshot), or when no list is given;
//   - events about one player's own business (money, power, radar, rank, sciences, upgrades, refusals) only for that player;
//   - `playerDefeated`, `gameOver` and the Blackout's `blackoutStarted` / `blackoutEnded` go to everyone (a superweapon launch is public);
//   - the AI's decisions (`ai*`) and the diagnostics (`unportedComponent`) only when asked for (QA, the debug overlay);
//   - `specialPowerFired` goes to everyone, except the launch of a decoy power (Ghost Army, the Mirage's Project): the caster's own side only, and so is the `oclRequested` of that launch;
//   - `clearedForConstruction` (scenery a new structure removes) when the viewer can see the ground there.
//   - 2050 Taps (docs/components/tap.md): `tapPlaced` to the tapper only; `tapDetected` to the structure's owner only; `tapEnded` to the tapper, and to the owner only when the owner's
//     hacker flushed it. A hacker inside a structure (a tap holder, `masked`) is named to nobody but its owner, and the owner's 'tap' money loss is not told: an unmarked Tap reaches
//     the owner by no event at all (the marker comes from the UI facts, `tapDetected`, once a detector finds it).

import type { ObjectId, PlayerIndex, SimEvent, SimObject, World } from '../contracts';
import { hasStatus } from '../core/status';

/** A hacker inside a structure (the Tap hides it as the Hijacker: `masked`): no event names it to another player. */
const insideATap = (o: SimObject): boolean => hasStatus(o.status, 'masked') && o.components.some((c) => c.type === 'tap');

/** The field(s) of each event type that name the object it is about. */
const SUBJECTS: Readonly<Partial<Record<SimEvent['type'], readonly string[]>>> = {
  objectCreated: ['id'], objectDestroyed: ['id'], objectDied: ['victim'], weaponFired: ['source'], projectileLaunched: ['source'], damaged: ['victim'],
  veterancyChanged: ['id'], oclRequested: ['source'], productionQueued: ['producer'], productionStarted: ['producer'], productionCancelled: ['producer'],
  unitProduced: ['id'], constructionPlaced: ['id'], constructionBegan: ['id'], constructionCompleted: ['id'], sold: ['id'], constructionCancelled: ['id'],
  boxGained: ['truck'], supplyDelivered: ['truck'], docked: ['docker'], undocked: ['docker'], contained: ['container'], released: ['container'],
  crateCollected: ['by'], parked: ['aircraft'], tookOff: ['aircraft'], landed: ['aircraft'], jetPackLanded: ['object'], decoyLaunched: ['source'], aflame: ['id'], extinguished: ['id'],
  // Milestone 6b: an event about one object follows the same rule. A stealthed enemy the viewer cannot see is not named by `stealthRevealed` or `detected` either.
  ownerChanged: ['id'], objectReplaced: ['to'], teleported: ['id'], garrisoned: ['building'], stealthRevealed: ['id'], detected: ['id'], mineDetonated: ['mine'], payloadDelivered: ['aircraft'],
  // GLA milestone: the same rule for the events about one object
  holeCreated: ['hole'], rebuildStarted: ['hole'], rebuilt: ['structure'], salvaged: ['by'], disguised: ['id'], undisguised: ['id'], hijacked: ['vehicle'],
  domeSoaked: ['dome'], domeBroken: ['dome'], domeRestored: ['dome'], // the dome's carrier (2050 Canopy)
  carBombMade: ['vehicle'], sabotaged: ['target'], boobyTrapDetonated: ['target'], riderChanged: ['id'], vehicleSniped: ['vehicle'], recrewed: ['vehicle'],
};

/** Events that are one player's own business. */
const PLAYER_ONLY: ReadonlySet<SimEvent['type']> = new Set<SimEvent['type']>([
  'moneyChanged', 'powerChanged', 'radarChanged', 'rankChanged', 'scienceGranted', 'upgradeCompleted', 'commandRejected',
  // Milestone 6b: a player's own power readiness, science purchases and battle plan (`specialPowerFired` stays public: a superweapon launch is announced to everyone)
  'specialPowerReady', 'specialPowerRunLost', 'sciencePurchased', 'battlePlanChanged',
  // GLA milestone: a bounty is paid to its owner; what died in a cave-in is the owner's business
  'cashBounty', 'caveIn', 'cashReceived',
]);

const EVERYONE: ReadonlySet<SimEvent['type']> = new Set<SimEvent['type']>(['playerDefeated', 'gameOver', 'blackoutStarted', 'blackoutEnded']);
const AI_AND_DIAGNOSTIC: ReadonlySet<SimEvent['type']> = new Set<SimEvent['type']>([
  'aiScript', 'aiBuildChosen', 'aiTeamQueued', 'aiTeamActivated', 'aiTeamDisbanded', 'aiFlag', 'aiCounter', 'aiRule', 'aiUnsupported', 'unportedComponent',
]);

/**
 * Open map (docs/plans/base-shield.md): the events about an object that is obscured to the viewer (inside an enemy base shield) that only draw or sound: a shot, a launched missile, a death, a fire.
 * Everything else about it (production, upgrades, construction, a veterancy rank, damage figures, alerts) informs, and is not told.
 */
const OBSCURED_DRAWN: ReadonlySet<SimEvent['type']> = new Set<SimEvent['type']>(['weaponFired', 'projectileLaunched', 'objectDied', 'objectDestroyed', 'aflame', 'extinguished', 'decoyLaunched']);

/** The powers (`power` of the rules) that make decoys. Their launch names the spot, so it is told to the caster's own side only: anyone else would know at once which units are not real. */
const DECOY_POWERS: ReadonlySet<string> = new Set(['ghostArmy', 'project']);

const sameSide = (world: EventWorld, caster: PlayerIndex, viewer: PlayerIndex): boolean => caster === viewer || world.relationship?.(caster, viewer) === 'allies';

/** Whether an object creation list makes a decoy (an object of kind `ghost`). */
function makesDecoys(world: EventWorld, ocl: string): boolean {
  const steps = world.content?.ocls?.get(ocl)?.steps ?? [];
  return steps.some((s) => s.kind === 'createObject' && s.objects.some((id) => world.content?.template(id)?.kinds.includes('ghost') === true));
}

export interface EventFilterOptions {
  /** Keep the `ai*` and diagnostic events (QA, the debug overlay). Default false. */
  includeAi?: boolean;
  /**
   * The ids the viewer already knows (it was sent them in a snapshot). An event about an object that is gone from the world is kept only when the viewer
   * knew it: a hidden enemy that died, or was made and died, between two snapshots is not announced. Absent: gone objects are always kept.
   */
  known?: ReadonlySet<ObjectId>;
}

/** What the filter reads of the world (`gameData` only for the open map's blasts; a stand-in without it is a shroud map; `content` and `relationship` for the launch of a decoy power). */
export type EventWorld = Pick<World, 'get' | 'vision'> & Partial<Pick<World, 'gameData' | 'content' | 'relationship'>>;

/** True when `viewer` may be told about `event` (see the rules above). */
export function eventVisibleTo(world: EventWorld, viewer: PlayerIndex, event: SimEvent, opts: EventFilterOptions = {}): boolean {
  if (EVERYONE.has(event.type)) return true;
  if (AI_AND_DIAGNOSTIC.has(event.type)) return opts.includeAi === true;
  // a Kiln Tap's siphon: the tapper is told its income; the owner sees its cash in the snapshot, but no event says why it fell
  if (event.type === 'moneyChanged' && event.reason === 'tap' && event.delta < 0) return false;
  if (PLAYER_ONLY.has(event.type)) return (event as { player?: PlayerIndex }).player === viewer;
  if (event.type === 'tapPlaced') return event.by === viewer;
  if (event.type === 'tapDetected') return event.owner === viewer;
  if (event.type === 'tapEnded') return event.by === viewer || (event.owner === viewer && event.reason === 'flushed');
  // Null Directive pilot P4: a hack is the business of the two players in it (the target's warning, the hacker's own feedback)
  if (event.type === 'hackIncoming' || event.type === 'hackEnded') return event.target === viewer || event.by === viewer;
  if (event.type === 'specialPowerFired' && DECOY_POWERS.has(world.content?.specialPowers?.get(event.power)?.power ?? '')) return sameSide(world, event.player, viewer);
  // the same launch, as the object list it runs: it carries the spot too, and the building or unit that cast it may well be in sight
  if (event.type === 'oclRequested' && makesDecoys(world, event.ocl)) {
    const caster = world.get(event.source);
    return caster !== undefined && sameSide(world, caster.owner, viewer);
  }
  if (event.type === 'weaponDetonated') {
    // A blast is seen where it lands: the firer's owner always, anyone else only when the viewer's vision is clear on the cell (a hidden attacker's shell
    // landing in view is still seen; one landing in the fog is not).
    const src = event.source === null ? undefined : world.get(event.source);
    if (src !== undefined && src.owner === viewer) return true;
    const v = world.vision;
    const at = v.cell(viewer, Math.floor(event.pos.x / v.cellSize), Math.floor(event.pos.y / v.cellSize));
    // on an open map an obscured cell reads `fogged`: the blast is still seen, blurred, like the shots that made it
    return at === 'clear' || (at === 'fogged' && world.gameData?.vision.mode === 'open');
  }
  if (event.type === 'clearedForConstruction') {
    const v = world.vision;
    const cx = Math.floor(event.footprint.center.x / v.cellSize);
    const cy = Math.floor(event.footprint.center.y / v.cellSize);
    return v.cell(viewer, cx, cy) === 'clear';
  }
  const keys = SUBJECTS[event.type];
  if (keys === undefined) return true;
  for (const key of keys) {
    const id = (event as unknown as Record<string, ObjectId | undefined>)[key];
    if (id === undefined) continue;
    const obj = world.get(id);
    if (obj === undefined) {
      // gone already: the viewer is told only about what it knew
      if (opts.known !== undefined && !opts.known.has(id)) return false;
      continue;
    }
    if (obj.owner === viewer) continue;
    if (insideATap(obj)) return false;
    const sight = world.vision.sightOf(viewer, obj);
    if (sight === 'visible') continue;
    if (sight === 'obscured' && OBSCURED_DRAWN.has(event.type)) continue; // a blurred fight is seen and heard; what informs is not told
    return false;
  }
  return true;
}

/** The events of a tick that `viewer` may be told, in order. */
export function eventsForViewer(world: EventWorld, viewer: PlayerIndex, events: readonly SimEvent[], opts: EventFilterOptions = {}): SimEvent[] {
  return events.filter((e) => eventVisibleTo(world, viewer, e, opts)).map((e) => (hitFromHiding(world, viewer, e) ? { ...e, hiddenSource: true as const } : e));
}

/** The viewer's object was hurt by an enemy its side cannot see (stealthed, no detector on it): the owner may be told that much, never who or where. */
function hitFromHiding(world: EventWorld, viewer: PlayerIndex, e: SimEvent): e is Extract<SimEvent, { type: 'damaged' }> {
  if (e.type !== 'damaged' || e.source === null) return false;
  const victim = world.get(e.victim);
  const source = world.get(e.source);
  if (victim === undefined || source === undefined || victim.owner !== viewer || source.owner === viewer) return false;
  return hasStatus(source.status, 'stealthed') && !hasStatus(source.status, 'detected') && world.vision.sightOf(viewer, source) !== 'visible';
}
