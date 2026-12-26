// Which 2050 objects get the Guard and Guard Area buttons, and how the buttons are added to their command sets (solar.io, 2026-10-25: "guard patrol areas ... for any type of
// military troop"). The rule reads the built object, not a hand list, so a unit added to a faction document later is covered by what it IS:
//   a player-controlled mobile unit (selectable, has a locomotor) that carries a weapon, and is not a builder (dozer), a gatherer (harvester) or a structure.
// Infantry, vehicles, tanks, aircraft and combat drones that are selectable all qualify; the Mason, Rigger, Ferry, Hauler and Tinker do not (their kinds), nor do
// the weaponless support units (Mender, Snoop, Jack, Glitch, Splicer, the transports with no gun). Slaved drones are not selectable, so they follow their master.
type Rec = Record<string, unknown>;

/** Object kinds that take a unit out of the military set, whatever it carries. */
const NOT_MILITARY_KINDS: readonly string[] = ['structure', 'dozer', 'harvester', 'portableStructure', 'immobile'];

export function isMilitaryUnit(o: Rec): boolean {
  const kinds = (o['kinds'] as string[] | undefined) ?? [];
  if (!kinds.includes('selectable')) return false;
  if (NOT_MILITARY_KINDS.some((k) => kinds.includes(k))) return false;
  const loco = o['locomotorSets'] as unknown[] | undefined;
  if (loco === undefined || loco.length === 0) return false;
  const sets = o['weaponSets'] as { weapons?: unknown[] }[] | undefined;
  return sets !== undefined && sets.some((s) => (s.weapons ?? []).length > 0);
}

/**
 * An attacker by kind with no weapon and no command set of its own: the Hush (jammer) and the Static (Faraday field) keep the tank archetype's `canAttack` with the weapon taken out,
 * so their bar was empty beside every other attacker's (playtest 2026-11-28). They take the shared military set. An object with a set of its own (the Tick's Latch, a transport's
 * Evacuate) keeps it as it is. Read before `addGuardButtons` gives anything a set.
 */
/** Bare attackers that carry a set of their own and still take Guard: the Hush, whose set holds its Hush Pulse button (docs/components/silence.md). */
const BARE_WITH_OWN_SET: ReadonlySet<string> = new Set(['u2050.Hush']);

export function isBareAttacker(o: Rec): boolean {
  const kinds = (o['kinds'] as string[] | undefined) ?? [];
  if (!kinds.includes('selectable') || !kinds.includes('canAttack') || NOT_MILITARY_KINDS.some((k) => kinds.includes(k))) return false;
  const loco = o['locomotorSets'] as unknown[] | undefined;
  const ownSet = o['commandSet'] === null || o['commandSet'] === undefined || BARE_WITH_OWN_SET.has(String(o['id']));
  return loco !== undefined && loco.length > 0 && !isMilitaryUnit(o) && ownSet;
}

/** The slots of the two buttons: the last two of the bar, which a mobile unit's own buttons (at most `unitSlotsMax`) never reach. */
export const GUARD_SLOT = 13;
export const GUARD_AREA_SLOT = 14;

export interface GuardWiring { guard: string; guardArea: string; ns: string }

/**
 * Adds Guard and Guard Area to every military object's command set. A set only military objects use is extended in place; a set shared with others (the transports'
 * Evacuate set) is copied as `<id>Armed` for the military users; an object with no set gets the shared `<ns>.Set_Military`. Returns the ids of the objects wired.
 */
export function addGuardButtons(objects: Rec[], commandSets: Rec[], w: GuardWiring): string[] {
  const buttons = [{ slot: GUARD_SLOT, command: w.guard }, { slot: GUARD_AREA_SLOT, command: w.guardArea }];
  const military = objects.filter((o) => isMilitaryUnit(o) || isBareAttacker(o));
  const setOf = (id: string): Rec | undefined => commandSets.find((s) => s['id'] === id);
  const slotsOf = (s: Rec): { slot: number; command: string }[] => s['slots'] as { slot: number; command: string }[];
  const bySet = new Map<string, Rec[]>();
  for (const o of military) {
    const cur = typeof o['commandSet'] === 'string' ? (o['commandSet'] as string) : `${w.ns}.Set_Military`;
    bySet.set(cur, [...(bySet.get(cur) ?? []), o]);
  }
  for (const [setId, users] of bySet) {
    let set = setOf(setId);
    if (set === undefined) { set = { id: setId, slots: [] }; commandSets.push(set); }
    const everyUserMilitary = objects.filter((o) => o['commandSet'] === setId).every((u) => isMilitaryUnit(u) || isBareAttacker(u));
    if (!everyUserMilitary) {
      // shared with an unarmed object: a copy for the armed ones
      const copyId = `${setId}Armed`;
      set = { id: copyId, slots: slotsOf(set).map((s) => ({ ...s })) };
      commandSets.push(set);
      for (const o of users) o['commandSet'] = copyId;
    } else {
      for (const o of users) o['commandSet'] = setId;
    }
    const slots = slotsOf(set);
    for (const b of buttons) {
      if (slots.some((s) => s.slot === b.slot)) throw new Error(`guard buttons: slot ${b.slot} of ${String(set['id'])} is taken`);
      slots.push({ ...b });
    }
    slots.sort((a, b) => a.slot - b.slot);
  }
  return military.map((o) => String(o['id'])).sort();
}
