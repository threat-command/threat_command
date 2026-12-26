// What a 2050 match loads on its load screen, before the first frame (audit root cause 7: about 274 MB of art arrived during play and every object was a dark footprint until it did).
//
//   always      every player's starting building and units, and the map's objects (supply docks, tech buildings): without them the first frame is not the game
//   tier one    what those can build or train directly (the builder's structures, the start building's units), cheapest first, while they fit `PRELOAD_BUDGET_BYTES`
//   streamed    everything else, as before: a build button prefetches its unit at interactive priority, the rest arrives in the background
//
// Pure: the rules rows and a size function in, a template list out.

/**
 * The art a match may fetch on the load screen beyond the always set, in bytes of download. The rest of tier one streams. 200 MB before the textures were packed smaller
 * (tools/ship/recompress.ts); lowered with them, so the same units load up front instead of the freed room being filled with more.
 */
export const PRELOAD_BUDGET_BYTES = 196_000_000;

export interface FactionRow { id: string; startingBuilding: string | null; startingUnits: readonly string[] }
export interface ObjectRow { id: string; commandSet: string | null; cost?: { money?: number } | null }
export interface CommandSetRow { id: string; slots: readonly { command: string }[] }
export interface CommandRow { id: string; action: string; object: string | null }

export interface PreloadInput {
  /** The faction id of every slot of the match. */
  slotFactions: readonly string[];
  factions: readonly FactionRow[];
  objects: readonly ObjectRow[];
  commandSets: readonly CommandSetRow[];
  commands: readonly CommandRow[];
  /** The templates the map places (`loaded.map.objects[].object`). */
  mapTemplates: readonly string[];
  /** Bytes a template's art costs to download; 0 for one that has no art (or is already stored: the caller may pass the cost of what is missing only). */
  bytesOf(template: string): number;
  /** Templates that share one download (the same group) report the same key, so a shared group is counted once. */
  groupOf?(template: string): string;
  budget?: number;
}

export interface PreloadPlan {
  /** In load order: the always set, then tier one that fits the budget. */
  templates: string[];
  always: string[];
  tierOne: string[];
  /** Tier-one templates left to stream (over the budget). */
  streamed: string[];
}

const BUILD_ACTIONS = new Set(['dozerConstruct', 'unitBuild']);

export function preloadPlan(inp: PreloadInput): PreloadPlan {
  const factionOf = new Map(inp.factions.map((f) => [f.id, f]));
  const objectOf = new Map(inp.objects.map((o) => [o.id, o]));
  const setOf = new Map(inp.commandSets.map((c) => [c.id, c]));
  const commandOf = new Map(inp.commands.map((c) => [c.id, c]));
  const groupOf = inp.groupOf ?? ((t: string) => t);

  const always: string[] = [];
  const seen = new Set<string>();
  const add = (list: string[], t: string): void => { if (!seen.has(t)) { seen.add(t); list.push(t); } };
  const starts: string[] = [];
  for (const id of new Set(inp.slotFactions)) {
    const f = factionOf.get(id);
    if (f === undefined) continue;
    if (f.startingBuilding !== null) { add(always, f.startingBuilding); starts.push(f.startingBuilding); }
    for (const u of f.startingUnits) { add(always, u); starts.push(u); }
  }
  for (const t of inp.mapTemplates) add(always, t);

  // tier one: the objects the start objects' command sets build or train, cheapest first
  const candidates: string[] = [];
  for (const s of starts) {
    const set = setOf.get(objectOf.get(s)?.commandSet ?? '');
    if (set === undefined) continue;
    for (const slot of set.slots) {
      const c = commandOf.get(slot.command);
      if (c !== undefined && BUILD_ACTIONS.has(c.action) && c.object !== null && !seen.has(c.object)) add(candidates, c.object);
    }
  }
  candidates.sort((a, b) => (objectOf.get(a)?.cost?.money ?? 0) - (objectOf.get(b)?.cost?.money ?? 0) || a.localeCompare(b));

  const budget = inp.budget ?? PRELOAD_BUDGET_BYTES;
  const counted = new Set(always.map(groupOf));
  let used = 0;
  const tierOne: string[] = [];
  const streamed: string[] = [];
  for (const t of candidates) {
    const g = groupOf(t);
    const cost = counted.has(g) ? 0 : inp.bytesOf(t);
    if (used + cost <= budget) { used += cost; counted.add(g); tierOne.push(t); } else streamed.push(t);
  }
  return { templates: [...always, ...tierOne], always, tierOne, streamed };
}

/**
 * The templates a watched scenario (`?game=2050&scenario=`) needs art for before its first frame: every object it places, then the map's own objects, each once. A scenario has no
 * starting building or units to name by faction, so these are the whole always list; without them the first frames drew the neutral stand-ins while the models downloaded.
 */
export function scenarioArtTemplates(placed: readonly { template: string }[], mapObjects: readonly { object: string }[]): string[] {
  return [...new Set([...placed.map((o) => o.template), ...mapObjects.map((o) => o.object)])];
}
