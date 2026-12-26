// The team orders that came with Milestone 6b (WP-D, plan 8): garrisons, named buildings, capture, evacuation and command-button abilities. Each is a port of the
// `ScriptActions::doTeam*` function named at it and acts only by commands (decision M6-D2): `enter`, `evacuate`, `specialPower`, `fireWeapon`, `upgrade` ... the sim's
// handlers apply the ordinary availability verdicts, so the AI does exactly what a human could. Team arguments arrive as the members the caller resolved.

import type { Command, CommandDef, ObjectView, SimObject } from '../contracts';
import { disabledBit } from '@threat-command/packs/sim';
import { isStructure, isUnderConstruction } from './objects';
import type { AiPlayer } from './player';
import { shieldHides } from './world';

const UNMANNED_BIT = 1 << disabledBit('unmanned');
/** EA `OPTION_ONE..THREE` of a Strategy Center button. */
function battlePlanOfOptions(options: readonly string[]): 'bombardment' | 'holdTheLine' | 'searchAndDestroy' | null {
  return options.includes('optionOne') ? 'bombardment' : options.includes('optionTwo') ? 'holdTheLine' : options.includes('optionThree') ? 'searchAndDestroy' : null;
}
const dist2 = (a: { x: number; y: number }, b: { x: number; y: number }): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const ids = (os: readonly ObjectView[]): number[] => os.map((o) => o.id);
const asSim = (o: ObjectView): SimObject => o as unknown as SimObject;

/** A 2050 town building narrows its entrants to the `garrisoner` kind (tools/content/garrisons.json): the picker asks its own container, as `support.ts` does. Every other building keeps the old infantry test, so a Zero Hour garrison hashes as before. */
function asksGarrisoner(b: ObjectView): boolean {
  for (const c of b.template.components) {
    if (c.type !== 'container.garrison') continue;
    const kinds = (c.config as { allowInsideKindOf?: unknown } | null)?.allowInsideKindOf;
    if (Array.isArray(kinds) && kinds.includes('garrisoner')) return true;
  }
  return false;
}

/** `doTeamEnterNamed`: the whole team enters the map object of that name. A name no object has (a template id, say) does nothing: EA resolves map names only. */
export function teamEnterNamed(ai: AiPlayer, members: readonly ObjectView[], name: string | undefined): void {
  if (name === undefined || members.length === 0) return;
  const target = ai.w.named(name);
  if (target === undefined) return;
  ai.issue({ type: 'enter', player: ai.player, objects: ids(members), target: target.id });
}

/**
 * Engine extension (2050 plans; EA's `doTeamEnterNamed` takes map names only): the team enters the nearest of the AI's own finished structures of that template that has a seat free,
 * as many as it has seats, then the next nearest (the Null Directive's Mites into its Core, where they add to a hack). Measured from the team's first member. The sim's own admission
 * rule still decides who may go in; a member it refuses simply stays outside.
 */
export function teamEnterOwnStructure(ai: AiPlayer, all: readonly ObjectView[], template: string | undefined): void {
  const members = all.filter((o) => !isStructure(o)); // the default team holds structures too; a building does not walk into another
  const leader = members[0];
  if (template === undefined || leader === undefined) return;
  const hosts = ai.tv.mine
    .filter((o) => o.template.id === template && isStructure(o) && !isUnderConstruction(o) && o.slots.contain !== undefined)
    .sort((a, b) => dist2(a.pos, leader.pos) - dist2(b.pos, leader.pos) || a.id - b.id);
  let next = 0;
  for (const h of hosts) {
    const seats = (h.slots.contain?.capacity() ?? 0) - (h.slots.contain?.used() ?? 0);
    const take = members.slice(next, next + Math.max(0, seats));
    next += take.length;
    if (take.length > 0) ai.issue({ type: 'enter', player: ai.player, objects: ids(take), target: h.id });
    if (next >= members.length) return;
  }
}

/** `doTeamExitAll`: the team of transports unloads (`groupEvacuate`). */
export function teamExitAll(ai: AiPlayer, members: readonly ObjectView[]): void {
  const carriers = members.filter((o) => (o.slots.contain?.used() ?? 0) > 0);
  if (carriers.length > 0) ai.issue({ type: 'evacuate', player: ai.player, objects: ids(carriers) });
}

/** `ActionManager::canPlayerGarrison`: a living structure with a garrison that is ours, or neutral and empty. */
function garrisonable(ai: AiPlayer, o: ObjectView): boolean {
  if (!isStructure(o) || isUnderConstruction(o)) return false;
  const g = o.slots.garrison;
  if (g === undefined) return false;
  if (o.owner === ai.player) return true;
  return o.owner === 0 && g.used() === 0;
}

/**
 * `doTeamGarrisonNearestBuilding`: from the leader (the first member), the garrisonable buildings by distance; each takes as many of the team's infantry as its own container admits
 * (`canContain`, the sim's rule: a town building admits the `garrisoner` line infantry, a Blockhouse any infantry), the team walked in order. A money hacker looks for an internet
 * center instead (any owner, no garrison test).
 */
export function teamGarrisonNearestBuilding(ai: AiPlayer, members: readonly ObjectView[]): void {
  const leader = members[0];
  if (leader === undefined) return;
  const hacker = leader.template.kinds.includes('moneyHacker');
  const buildings = ai.w.objects()
    .filter((o) => (hacker ? o.template.kinds.includes('fsInternetCenter') && o.slots.contain !== undefined : garrisonable(ai, o)))
    .sort((a, b) => dist2(a.pos, leader.pos) - dist2(b.pos, leader.pos) || a.id - b.id);
  let next = 0;
  for (const b of buildings) {
    const seats = b.slots.contain === undefined ? 0 : b.slots.contain.capacity() - b.slots.contain.used();
    const take: ObjectView[] = [];
    while (take.length < seats) {
      const u = members[next++];
      if (u === undefined) break;
      const fits = asksGarrisoner(b)
        ? b.slots.contain?.canContain(asSim(u)) === true
        : u.template.kinds.includes('infantry') && !u.template.kinds.includes('noGarrison');
      if (u.slots.ai !== undefined && fits) take.push(u);
    }
    if (take.length > 0) ai.issue({ type: 'enter', player: ai.player, objects: ids(take), target: b.id });
    if (next >= members.length) return;
  }
}

/** `doTeamCaptureNearestUnownedFactionUnit`: the team enters the nearest unmanned object that is neutral or an enemy's, measured from the group's center. */
export function teamCaptureNearestUnownedFactionUnit(ai: AiPlayer, members: readonly ObjectView[]): void {
  if (members.length === 0) return;
  const c = { x: members.reduce((s, o) => s + o.pos.x, 0) / members.length, y: members.reduce((s, o) => s + o.pos.y, 0) / members.length };
  let best: ObjectView | undefined;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of ai.w.objects()) {
    if (((o.disabled[0] ?? 0) & UNMANNED_BIT) === 0 || o.owner === ai.player) continue;
    if (o.owner !== 0 && ai.w.relationship(ai.player, o.owner) === 'allies') continue;
    if (shieldHides(ai, o)) continue; // inside an enemy base shield: the sim would refuse the order
    const d = dist2(o.pos, c);
    if (d < bestD || (d === bestD && best !== undefined && o.id < best.id)) { best = o; bestD = d; }
  }
  if (best !== undefined) ai.issue({ type: 'enter', player: ai.player, objects: ids(members), target: best.id });
}

// ---- command buttons --------------------------------------------------------------------------------------------------------------------------

/** The button a script names: its ruleset id (the importer resolves the plan's names to ids when it compiles the plan). */
export function buttonNamed(ai: AiPlayer, name: string | undefined): CommandDef | undefined {
  if (name === undefined) return undefined;
  return ai.w.content.commands.get(name);
}

/** Whether the button can be used by `o` now: the control bar's own verdict (`isValidToUseOn`). */
export function buttonUsable(ai: AiPlayer, o: ObjectView, cmd: CommandDef): boolean {
  return ai.w.queries.buttonStatus(o, cmd).state === 'active';
}

/** The command a no-target use of the button stands for (`obj->doCommandButton`), or null for a button the AI cannot press without a target. */
export function commandForButton(ai: AiPlayer, cmd: CommandDef, objects: readonly number[], target?: { obj?: number; pos?: { x: number; y: number } }): Command | null {
  const player = ai.player;
  const aim = target === undefined ? {} : { ...(target.obj !== undefined ? { target: target.obj } : {}), ...(target.pos !== undefined ? { pos: target.pos } : {}) };
  switch (cmd.action) {
    case 'specialPower':
    case 'specialPowerFromShortcut': {
      const plan = battlePlanOfOptions(cmd.options);
      if (plan !== null) return { type: 'battlePlan', player, objects: [...objects], plan };
      return cmd.specialPower === null ? null : { type: 'specialPower', player, objects: [...objects], power: cmd.specialPower, ...aim };
    }
    case 'fireWeapon':
      return cmd.weaponSlot === null ? null : { type: 'fireWeapon', player, objects: [...objects], slot: cmd.weaponSlot, ...(target?.obj !== undefined ? { target: target.obj } : {}), ...(target?.pos !== undefined ? { pos: target.pos } : {}) };
    case 'switchWeapon':
      return cmd.weaponSlot === null ? null : { type: 'switchWeapon', player, objects: [...objects], slot: cmd.weaponSlot };
    case 'objectUpgrade':
    case 'playerUpgrade':
      return cmd.upgrade === null ? null : { type: 'upgrade', player, objects: [...objects], upgrade: cmd.upgrade };
    case 'toggleOvercharge': return { type: 'toggleOvercharge', player, objects: [...objects] };
    case 'evacuate': return { type: 'evacuate', player, objects: [...objects] };
    case 'hackInternet': return { type: 'hackInternet', player, objects: [...objects] }; // `doCommandButton`: GUI_COMMAND_HACK_INTERNET -> `aiHackInternet`
    default: return null;
  }
}

/** `doTeamUseCommandButtonAbility`: every member whose button is usable presses it (a power takes no target here). */
export function teamUseCommandButton(ai: AiPlayer, members: readonly ObjectView[], name: string | undefined, fraction = 1): void {
  const cmd = buttonNamed(ai, name);
  if (cmd === undefined) return;
  const usable = members.filter((o) => buttonUsable(ai, o, cmd));
  const n = fraction >= 1 ? usable.length : Math.trunc(fraction * usable.length); // doTeamPartialUseCommandButton: `percentage / 100 * count`, truncated
  const chosen = usable.slice(0, n);
  if (chosen.length === 0) return;
  const c = commandForButton(ai, cmd, ids(chosen));
  if (c !== null) ai.issue(c);
  else ai.unsupported(`commandButton:${cmd.action}`);
}

/**
 * `doTeamUseCommandButtonOnNearestObjectType`: the group's source member (the first that has the button) presses it at the nearest enemy or neutral object of the type
 * (one template, or the AI's object list of that name), measured from the group's center and valid for the button.
 */
export function teamUseCommandButtonOnNearestObjectType(ai: AiPlayer, members: readonly ObjectView[], name: string | undefined, type: string | undefined): void {
  const cmd = buttonNamed(ai, name);
  if (cmd === undefined || type === undefined || members.length === 0) return;
  const source = members.find((o) => buttonUsable(ai, o, cmd) || cmd.action === 'specialPower');
  if (source === undefined) return;
  const wanted = new Set(ai.lists.get(type) ?? [type]);
  const c = { x: members.reduce((s, o) => s + o.pos.x, 0) / members.length, y: members.reduce((s, o) => s + o.pos.y, 0) / members.length };
  let best: ObjectView | undefined;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of ai.w.objects()) {
    if (!wanted.has(o.template.id) || o.owner === ai.player) continue;
    if (o.owner !== 0 && ai.w.relationship(ai.player, o.owner) === 'allies') continue;
    const d = dist2(o.pos, c);
    if (d < bestD || (d === bestD && best !== undefined && o.id < best.id)) { best = o; bestD = d; }
  }
  if (best === undefined) return;
  const usable = members.filter((o) => buttonUsable(ai, o, cmd) || o.id === source.id);
  const command = commandForButton(ai, cmd, ids(usable), { obj: best.id });
  if (command !== null) ai.issue(command);
  else ai.unsupported(`commandButton:${cmd.action}`);
}

/** `evaluateSkirmishCommandButtonIsReady`: with `all`, every member that has the button can press it now; otherwise some member can. */
export function commandButtonReady(ai: AiPlayer, members: readonly ObjectView[], name: string | undefined, all: boolean): boolean {
  const cmd = buttonNamed(ai, name);
  if (cmd === undefined) return false;
  for (const o of members) {
    if (cmd.specialPower !== null) {
      if (!ai.w.powers.modulesOf(ai.player, cmd.specialPower).some((s) => s.object.id === o.id)) continue;
    } else if (cmd.upgrade === null) continue;
    if (buttonUsable(ai, o, cmd)) {
      if (!all) return true;
    } else if (all) return false;
  }
  return all;
}
