// What a click on an object or the ground means for the selection: EA's `CommandTranslator::evaluateContextCommand` (CommandXlat.cpp:1425-2331), with the base-building orders on top of the
// M4 ones (plan 6.12 step 4). Pure: the UI says what was clicked, this says what the sim is told and what the cursor shows.
//
// EA walks one ladder and takes the first rung that fits (the line is where the rung starts in CommandXlat.cpp):
//   1712 resume construction   dozer on an allied structure still being built
//   1744 dock                  harvester on a supply source or its own supply centre
//   1782 repair                dozer on a damaged structure (not an enemy's)
//   1814 get repaired          damaged vehicle on a repair pad of an ally
//   1848 get healed            damaged infantry on a heal pad of an ally
//   1880 hijack                a unit with a ready hijack button on an enemy vehicle; then car bomb, then sabotage (an enemy structure)
//   ---- salvage            2050: a Tinker on a wreck (before hijack; EA has no such rung)
//   1965 enter                 infantry / vehicles on a transport; infantry on a garrisonable building (own, or any that is empty and not a faction structure)
//   1986 attack                an enemy object, when any selected unit can attack
//   2060 capture / hacks       unarmed selection with a ready capture or hack button on a fitting target (after attack, so anything armed attacks)
//   2204 rally point           producers on the ground
//   2235 move                  the ground (an object that no rung fits is NOT a move: EA returns no command, and the selection translator selects it instead)
// The special rungs (1880-2201) work from the selection's control-bar buttons (`specials.ts`: a unit has the order when its button is there and ready), and a click confirms through the same
// `confirmCommand` as the button's targeting mode, so it sends the command the button would. Hijack (an enemy vehicle that is not an aircraft, boat or drone), car bomb (a vehicle with a car-bomb
// weapon set) and sabotage (an enemy structure) come before enter, as in EA; capture (an enemy structure, or a capturable one that is not an ally's, with no garrison inside) and the hacks (an
// enemy vehicle; an enemy cash generator; an enemy capturable or technology structure) come after attack, so a selection with anything armed attacks instead. A target no rung fits goes on down the
// ladder unchanged. The sim has the last word (a module's own checks, stealth and the like): a click it refuses does nothing, as the button's click would. Not rungs: snipe, defect, bribe and
// cut power (EA's ActionManager has them but the ladder never asks), prisoner pick-up (EA compiles it out), salvage (a crate walked onto, a move here).
//
// Two ways to read the same ladder, because the engine has two mouse models (`mouse.ts`): the default model (`legacy` false) is EA's, where the click on an own unit with nothing to do selects it;
// the alternate model's right-click (`legacy` true) is the one this engine had before, where a right-click on a friendly object with nothing to do moves to it.
import type { Command, Relationship } from '@threat-command/sim';
import { confirmCommand, startEnterTargeting, startTargeting } from '../ui/targeting';
import type { Hover, TargetingState } from '../ui/targeting';
import { ordersFor, isCivilianBuilding } from './orders';
import type { Target } from './orders';
import type { ContextSpecial, SpecialRung } from './specials';

/** Under construction: the sim's `constructionPercent` runs 0..100 while building; -1 is complete and below that the object is being sold. */
export const isUnderConstruction = (construction: number): boolean => construction >= 0 && construction < 100;

export interface ContextUnit {
  id: number;
  x: number;
  y: number;
  owner: number;
  /** Engine kind names of its template. */
  kinds: readonly string[];
  /** Fraction of max health, 0..1. */
  health: number;
  construction: number;
  /** The template has a weapon (EA `isAbleToAttack`); absent means "unknown", which counts as armed (the sim refuses a shot it cannot make). */
  armed?: boolean;
  /** Ruleset id of its template: the selection's buttons are the first unit's, so a special order goes to the units of that template (`ContextEnv.specialsTemplate`). */
  template?: string;
  /** The template gathers scrap (2050's Tinker, `TemplateInfo.scrapGather`): a wreck under the click is salvaged. */
  gatherer?: boolean;
  /** In the air now (the snapshot's airborne flag). Absent: on the ground. */
  airborne?: boolean;
}

export interface ContextTarget {
  id: number;
  x: number;
  y: number;
  owner: number;
  kinds: readonly string[];
  health: number;
  construction: number;
  /** A garrisonable building: the seats it has (`TemplateInfo.garrisonMax`) and the occupants now (the snapshot's `garrison`). Absent for everything else. */
  garrisonMax?: number;
  garrison?: number;
  /** The building has a hacker bay (`container.hackers`, `TemplateInfo.hackerBay`): its owner's hackers can be sent in. Absent for everything else. */
  hackerBay?: boolean;
  /** The structure's bounding-circle radius (the sim's `tap` reach: a box's diagonal half, else its major radius): where a hacker stands to flush it. Absent: `DEFAULT_REACH`. */
  reach?: number;
  /** The template has a car-bomb weapon set (`TemplateInfo.carBombable`): the one thing that tells a vehicle a Terrorist can convert from one it cannot. */
  carBombable?: boolean;
}

export interface ContextEnv {
  player: number;
  relation(a: number, b: number): Relationship;
  /** The selection's command set has a rally-point button (so these are producers). */
  canRally: boolean;
  /** The special orders of the selection's buttons (`specialsOf`); absent or empty: no special rung. */
  specials?: readonly ContextSpecial[];
  /** The template those buttons belong to (the first selected unit's); only units of it are given a special order. Absent: every unit. */
  specialsTemplate?: string;
  /**
   * The 2050 game's map structures are in play (objectives O11; the app sets it from the game being played): armed capturers capture or claim what the attack rung cannot take, and
   * a capture shows its own cursor (`cursorFor`). Absent or false (Zero Hour): EA's ladder, where an armed selection never reaches the capture rung, and a capture shows the enter cursor.
   */
  objectives?: boolean;
}

/** What the click amounts to; the cursor and the app's reaction follow it. `select` and `none` carry no command: the first means "this own object is what was meant, select it". */
export type ContextKind = 'attack' | 'forceAttack' | 'move' | 'resume' | 'repair' | 'dock' | 'enter' | 'garrison' | 'getRepaired' | 'getHealed' | 'rally' | 'salvage' | 'flush' | 'select' | 'none' | SpecialRung;

export interface ContextVerdict { kind: ContextKind; commands: Command[] }

export interface ContextMods {
  /** Ctrl: EA's force-attack mode (`isInForceAttackMode`): fire at the object or the ground, friendly or not. */
  forceAttack?: boolean;
  /** Alt: EA's force-move mode (`isInForceMoveToMode`): the object under the mouse is ignored, the click is a move to the ground. */
  forceMove?: boolean;
  /** Shift: EA's prefer-selection mode: an own object under the mouse is selected, not interacted with (CommandXlat.cpp:1470). */
  preferSelection?: boolean;
  /** The alternate model's right-click (see the file head). */
  legacy?: boolean;
}

const has = (kinds: readonly string[], ...any: string[]): boolean => any.some((k) => kinds.includes(k));
const isStructure = (kinds: readonly string[]): boolean => has(kinds, 'structure');
const armedOf = (u: ContextUnit): boolean => u.armed !== false;

/** EA `KINDOFMASK_FS` (the sim's `FACTION_STRUCTURE_KINDS`): a garrison of someone else's cannot take one of these. */
const FACTION_KINDS: readonly string[] = [
  'fsFactory', 'fsBaseDefense', 'fsTechnology', 'fsSupplyDropzone', 'fsSuperweapon', 'fsBlackMarket', 'fsSupplyCenter', 'fsStrategyCenter', 'fsFake', 'fsInternetCenter', 'fsAdvancedTech',
  'fsBarracks', 'fsWarFactory', 'fsAirfield',
];

/** EA `canEnterObject` for a garrisonable building (ActionManager.cpp:526-715, as far as the client knows the building): seats left for own, empty and not a faction structure for anyone else's. */
function canGarrison(target: ContextTarget, ownerIsPlayer: boolean): boolean {
  const max = target.garrisonMax ?? 0;
  if (max <= 0 || target.construction !== -1) return false;
  const inside = target.garrison ?? 0;
  if (ownerIsPlayer) return inside < max;
  return inside === 0 && !has(target.kinds, ...FACTION_KINDS);
}

interface Claim { kind: ContextKind; command: Command }

const AIRBORNE_OR_WATER = ['aircraft', 'boat'];

/** Whether the special order of `rung` takes `t`: EA's `ActionManager::canHijackVehicle` ... `canDisableBuildingViaHacking`, as far as the client knows the object (the relation of the button's options is checked by the confirmation). */
function rungFits(rung: SpecialRung, t: ContextTarget, rel: Relationship, own: boolean): boolean {
  if (t.construction !== -1) return false;
  const enemy = rel === 'enemies';
  const structure = has(t.kinds, 'structure');
  const vehicle = has(t.kinds, 'vehicle');
  const hole = has(t.kinds, 'rebuildHole');
  switch (rung) {
    case 'hijack': return enemy && vehicle && !has(t.kinds, ...AIRBORNE_OR_WATER, 'drone', 'immuneToCapture');
    case 'carBomb': return vehicle && t.carBombable === true && t.owner !== 0 && !has(t.kinds, ...AIRBORNE_OR_WATER);
    case 'sabotage': return enemy && structure;
    case 'tap': return enemy && structure && !has(t.kinds, 'wall', 'fence', 'mine', 'boobyTrap', 'bridge', 'inert', 'unattackable');
    case 'latch': return enemy && vehicle && !has(t.kinds, ...AIRBORNE_OR_WATER, 'structure');
    case 'capture': return structure && !has(t.kinds, 'immuneToCapture') && (enemy || (has(t.kinds, 'capturable') && rel !== 'allies' && !own)) && (t.garrison ?? 0) === 0;
    case 'hackVehicle': return enemy && vehicle && !has(t.kinds, 'aircraft');
    case 'stealCash': return enemy && has(t.kinds, 'cashGenerator') && has(t.kinds, 'capturable') && !hole;
    case 'hackBuilding': return enemy && structure && !hole && (has(t.kinds, 'capturable') || (has(t.kinds, 'fsTechnology') && !has(t.kinds, 'immuneToCapture')));
  }
}

/** The relation as a `Hover` knows it. */
function hoverOf(t: ContextTarget, rel: Relationship, own: boolean): Hover {
  return { kind: 'object', id: t.id, relation: own || rel === 'allies' ? 'ally' : rel === 'enemies' ? 'enemy' : 'neutral', pos: { x: t.x, y: t.y } };
}

/**
 * The commands of the special rungs in `rungs` for `units` against `target`: each rung's first button that fits, confirmed as that button's targeting mode would confirm it. One rung takes
 * all the units given (the sim sends the order only to those that can do it, as for the button).
 */
function specialClaims(units: readonly ContextUnit[], target: ContextTarget, env: ContextEnv, rungs: readonly SpecialRung[]): Claim[] {
  const specials = env.specials;
  if (specials === undefined || specials.length === 0 || units.length === 0) return [];
  const own = target.owner === env.player;
  const rel = own ? 'allies' : env.relation(env.player, target.owner);
  const doers = env.specialsTemplate === undefined ? units : units.filter((u) => u.template === env.specialsTemplate);
  if (doers.length === 0) return [];
  const ids = doers.map((u) => u.id);
  for (const rung of rungs) {
    const sp = specials.find((s) => s.rung === rung);
    if (sp === undefined || !rungFits(rung, target, rel, own)) continue;
    const state: TargetingState = sp.click.kind === 'enter' ? startEnterTargeting(sp.click, sp.command, ids) : startTargeting(sp.click, ids);
    const command = confirmCommand(state, env.player, hoverOf(target, rel, own));
    if (command !== null) return [{ kind: rung, command }];
  }
  return [];
}

/** The reach assumed for a structure whose bounding circle the click rules were not given. */
const DEFAULT_REACH = 30;
/** How far outside a structure's edge a hacker is sent to flush it: well inside the sim's `flushRange` (60), leaving room for a group's formation spread. */
export const FLUSH_STANDOFF = 20;

/** The point beside `target`'s edge on the side of `from` (the hackers' centre), where a hacker flushes the structure. Deterministic: the unit vector from the target to `from`, +x when they coincide. */
export function flushPoint(target: { x: number; y: number; reach?: number }, from: { x: number; y: number }): { x: number; y: number } {
  const dx = from.x - target.x;
  const dy = from.y - target.y;
  const d = Math.hypot(dx, dy);
  const r = (target.reach ?? DEFAULT_REACH) + FLUSH_STANDOFF;
  return d === 0 ? { x: target.x + r, y: target.y } : { x: target.x + (dx / d) * r, y: target.y + (dy / d) * r };
}

/** The rungs of the ladder that name the object (resume .. enter), for the units each fits. Each unit takes at most one. */
function objectClaims(mine: readonly ContextUnit[], target: ContextTarget, env: ContextEnv): Claim[] {
  const out: Claim[] = [];
  const claimed = new Set<number>();
  const claim = (kind: ContextKind, units: readonly ContextUnit[], make: (ids: number[]) => Command): void => {
    if (units.length === 0) return;
    for (const u of units) claimed.add(u.id);
    out.push({ kind, command: make(units.map((u) => u.id)) });
  };
  const own = target.owner === env.player;
  const ally = own || env.relation(env.player, target.owner) === 'allies';
  // a special rung takes every unit not claimed by an earlier rung (EA hands it to the whole selection)
  const claim2 = (cs: readonly Claim[]): void => {
    for (const c of cs) {
      if ('objects' in c.command) for (const id of c.command.objects) claimed.add(id);
      out.push(c);
    }
  };

  if (own && isStructure(target.kinds)) {
    const dozers = mine.filter((u) => has(u.kinds, 'dozer'));
    if (isUnderConstruction(target.construction)) claim('resume', dozers, (objects) => ({ type: 'resumeBuild', player: env.player, objects, target: target.id }));
    else if (target.construction === -1 && target.health < 1) claim('repair', dozers, (objects) => ({ type: 'repair', player: env.player, objects, target: target.id }));
  }
  // Land at an airfield of one's own side (EA `canEnterObject`, `canGetRepairedAt`; the sim refuses any other). An aircraft standing on this one already is left out, so the click selects it.
  if (ally && has(target.kinds, 'fsAirfield') && target.construction === -1) {
    const flyers = mine.filter((u) => has(u.kinds, 'aircraft') && !has(u.kinds, 'harvester') && (u.airborne === true || Math.hypot(u.x - target.x, u.y - target.y) > (target.reach ?? DEFAULT_REACH)));
    claim('enter', flyers, (objects) => ({ type: 'enter', player: env.player, objects, target: target.id }));
  }
  if (target.construction === -1) {
    if (has(target.kinds, 'supplySource') || (own && has(target.kinds, 'fsSupplyCenter'))) {
      claim('dock', mine.filter((u) => !claimed.has(u.id) && has(u.kinds, 'harvester')), (objects) => ({ type: 'dock', player: env.player, objects, target: target.id }));
    }
    if (own && has(target.kinds, 'repairPad')) {
      claim('getRepaired', mine.filter((u) => !claimed.has(u.id) && has(u.kinds, 'vehicle') && u.health < 1), (objects) => ({ type: 'dock', player: env.player, objects, target: target.id }));
    }
    if (ally && has(target.kinds, 'healPad')) {
      claim('getHealed', mine.filter((u) => !claimed.has(u.id) && has(u.kinds, 'infantry') && u.health < 1), (objects) => ({ type: 'enter', player: env.player, objects, target: target.id }));
    }
    // 2050: a Tinker salvages a wreck (a person's idle Tinker never does it alone); the sim sends only units with `scrapGather` on the job
    if (has(target.kinds, 'wreck')) claim('salvage', mine.filter((u) => !claimed.has(u.id) && u.gatherer === true), (objects) => ({ type: 'gatherScrap', player: env.player, objects, target: target.id }));
    claim2(specialClaims(mine.filter((u) => !claimed.has(u.id)), target, env, ['hijack', 'carBomb', 'sabotage']));
    if (own && has(target.kinds, 'transport')) {
      const riders = mine.filter((u) => !claimed.has(u.id) && u.id !== target.id && has(u.kinds, 'infantry', 'vehicle') && !has(u.kinds, 'structure', 'transport'));
      claim('enter', riders, (objects) => ({ type: 'enter', player: env.player, objects, target: target.id }));
    }
    if (own && target.hackerBay === true) {
      claim('enter', mine.filter((u) => !claimed.has(u.id) && has(u.kinds, 'hacker')), (objects) => ({ type: 'enter', player: env.player, objects, target: target.id }));
    }
    if (own && isStructure(target.kinds) && target.construction === -1) {
      // 2050 flush: an own structure that no rung above gave the hackers is where they go to clear a Tap; the sim's flush scan does the rest once one stands within `flushRange` of the edge
      const hackers = mine.filter((u) => !claimed.has(u.id) && has(u.kinds, 'hacker'));
      if (hackers.length > 0) {
        const from = { x: hackers.reduce((a, u) => a + u.x, 0) / hackers.length, y: hackers.reduce((a, u) => a + u.y, 0) / hackers.length };
        claim('flush', hackers, (objects) => ({ type: 'move', player: env.player, objects, to: flushPoint(target, from) }));
      }
    }
    if (canGarrison(target, own)) {
      claim('garrison', mine.filter((u) => !claimed.has(u.id) && has(u.kinds, 'infantry') && !has(u.kinds, 'structure')), (objects) => ({ type: 'enter', player: env.player, objects, target: target.id }));
    }
  }
  return out;
}

/**
 * What a click at `ground` (on `target` when it hit an object) amounts to for `selection`. Units of the selection that do not belong to the player are ignored.
 * Ctrl (`forceAttack`) fires at the object or the ground whoever it belongs to; Alt (`forceMove`) ignores the object; Shift (`preferSelection`) leaves an own object alone.
 */
export function evaluateContext(selection: readonly ContextUnit[], ground: { x: number; y: number }, target: ContextTarget | null, env: ContextEnv, mods: ContextMods = {}): ContextVerdict {
  const mine = selection.filter((u) => u.owner === env.player);
  if (mine.length === 0) return { kind: 'none', commands: [] };

  if (mods.forceAttack === true) {
    const armed = mine.filter(armedOf);
    if (armed.length === 0) return { kind: 'none', commands: [] };
    const t: Target | null = target === null ? null : { id: target.id, owner: target.owner, x: target.x, y: target.y, ...(has(target.kinds, 'wreck') ? { wreck: true as const } : {}), ...(isCivilianBuilding(target.owner, target.kinds) ? { civilian: true as const } : {}) };
    return { kind: 'forceAttack', commands: ordersFor({ kind: 'forceFire', ground, target: t }, armed.map((u) => ({ id: u.id, x: u.x, y: u.y })), env.player, env.relation) };
  }

  const t = mods.forceMove === true ? null : target;
  const own = t !== null && t.owner === env.player;
  // EA CommandXlat.cpp:1470: with Shift held an own object under the mouse is for selecting
  if (t !== null && own && mods.preferSelection === true) return { kind: 'select', commands: [] };

  const structuresOnly = mine.every((u) => isStructure(u.kinds));
  if (structuresOnly) {
    // selected buildings: an enemy in reach is attacked by the armed ones (EA's attack rung precedes the rally rung); otherwise the click sets the producers' rally point
    if (t !== null && !mods.legacy) {
      if (env.relation(env.player, t.owner) === 'enemies') {
        const armed = mine.filter(armedOf);
        return armed.length === 0 ? { kind: 'none', commands: [] } : { kind: 'attack', commands: [{ type: 'attackObject', player: env.player, objects: armed.map((u) => u.id), target: t.id }] };
      }
      return { kind: 'select', commands: [] };
    }
    if (!env.canRally) return { kind: 'none', commands: [] };
    return { kind: 'rally', commands: [{ type: 'setRally', player: env.player, objects: mine.map((u) => u.id), to: { x: ground.x, y: ground.y } }] };
  }

  const claims = t === null ? [] : objectClaims(mine, t, env);
  const commands: Command[] = claims.map((c) => c.command);
  let kind: ContextKind = claims[0]?.kind ?? 'none';
  const claimedIds = new Set(commands.flatMap((c) => ('objects' in c ? c.objects : [])));
  const rest = mine.filter((u) => !claimedIds.has(u.id));

  // the rungs after attack (capture, the hacks): taken when no selected unit is armed, as EA's attack rung would have the whole selection otherwise. In the 2050 game (`env.objectives`)
  // a target the attack rung cannot take (not an enemy's, or `unattackable`, as a map structure) leaves armed capturers nothing else to do, so the rungs are open to them there too
  // (objectives O11). Zero Hour keeps EA's ladder.
  const attackRungTakes = t !== null && env.relation(env.player, t.owner) === 'enemies' && !has(t.kinds, 'unattackable');
  const tail = t !== null && (!rest.some(armedOf) || (env.objectives === true && !attackRungTakes)) ? specialClaims(rest, t, env, ['capture', 'hackVehicle', 'stealCash', 'hackBuilding']) : [];
  if (tail.length > 0) return { kind: tail[0]?.kind ?? 'none', commands: [...commands, ...tail.map((c) => c.command)] };

  if (rest.length > 0) {
    if (t === null) {
      const movers = rest.filter((u) => !isStructure(u.kinds) || mods.legacy === true);
      if (movers.length > 0) {
        commands.push(...ordersFor({ kind: 'smart', ground, target: null }, movers.map((u) => ({ id: u.id, x: u.x, y: u.y })), env.player, env.relation));
        if (kind === 'none') kind = 'move';
      }
    } else if (env.relation(env.player, t.owner) === 'enemies') {
      const attackers = rest.filter(armedOf);
      if (attackers.length > 0) {
        commands.push({ type: 'attackObject', player: env.player, objects: attackers.map((u) => u.id), target: t.id });
        if (kind === 'none') kind = 'attack';
      }
    } else if (mods.legacy === true) {
      commands.push(...ordersFor({ kind: 'smart', ground, target: { id: t.id, owner: t.owner, x: t.x, y: t.y } }, rest.map((u) => ({ id: u.id, x: u.x, y: u.y })), env.player, env.relation));
      if (kind === 'none') kind = 'move';
    }
  }
  // nothing fits an object that is not an enemy: EA gives no command and the selection translator picks it (SelectionXlat.cpp:632)
  if (commands.length === 0) return { kind: t !== null && t.owner !== env.player && env.relation(env.player, t.owner) === 'enemies' ? 'none' : t !== null ? 'select' : 'none', commands: [] };
  return { kind, commands };
}

/** The commands for a right-click at `ground`, on `target` when the click hit an object: the alternate model's right-click (the ladder above, and a move to a friendly object that nothing fits). */
export function contextOrders(selection: readonly ContextUnit[], ground: { x: number; y: number }, target: ContextTarget | null, env: ContextEnv): Command[] {
  return evaluateContext(selection, ground, target, env, { legacy: true }).commands;
}
