// What a faction, or a map, can bring on screen, read off the rules rows: the download (coreDownload.ts) fetches the armies of a match before the rest of the release.
//
// An army is everything reachable from the faction's starting objects through any rules row (command sets, commands, upgrades, powers, creation lists, weapons, components): every
// string in a row that names another row is followed. Then what only the faction's power and promotion sets reach, then any object the rules give the faction that nothing led to.
// Another playable faction's objects are not followed. Pure.

export interface Row { id: string }
export interface ArmyRulesInput {
  factions: readonly (Row & { startingBuilding: string | null; startingUnits: readonly string[]; playable?: boolean })[];
  objects: readonly (Row & { faction?: string | null; cost?: { money?: number } | null })[];
  /** Every other table a row may name: command sets, commands, upgrades, powers, creation lists, weapons, sciences. */
  tables: readonly (readonly Row[])[];
}

/** One object of an army: `depth` is how many objects lie between it and the start (the sooner it can appear, the smaller). */
export interface Soon { template: string; depth: number; cost: number }

export const bySoonest = (a: Soon, b: Soon): number => a.depth - b.depth || a.cost - b.cost || a.template.localeCompare(b.template);

function stringsOf(v: unknown, out: string[]): string[] {
  if (typeof v === 'string') out.push(v);
  else if (v !== null && typeof v === 'object') for (const x of Object.values(v)) stringsOf(x, out);
  return out;
}

export class RulesGraph {
  private readonly objects: Map<string, ArmyRulesInput['objects'][number]>;
  private readonly rows = new Map<string, Row[]>();
  private readonly playable: Set<string>;

  constructor(private readonly rules: ArmyRulesInput) {
    this.objects = new Map(rules.objects.map((o) => [o.id, o]));
    for (const table of rules.tables) for (const r of table) this.rows.set(r.id, [...(this.rows.get(r.id) ?? []), r]);
    this.playable = new Set(rules.factions.filter((f) => f.playable !== false).map((f) => f.id));
  }

  get factions(): string[] { return [...this.playable]; }

  /** Breadth first from `roots`, one depth per object passed through; `seen` keeps what an earlier walk already has. */
  private walk(roots: readonly string[], faction: string | null, seen: Map<string, number>, visited: Set<string>, from: number): void {
    let level = [...roots];
    for (let depth = from; level.length > 0; depth++) {
      const next: string[] = [];
      const queue = level;
      for (let i = 0; i < queue.length; i++) {
        const id = queue[i] as string;
        if (visited.has(id)) continue;
        const object = this.objects.get(id);
        if (object !== undefined) {
          const owner = object.faction ?? null;
          if (faction !== null && owner !== null && owner !== faction && this.playable.has(owner)) continue;
          visited.add(id);
          seen.set(id, depth);
          next.push(...stringsOf(object, []));
          // rows that share the object's id are reached with it
          for (const r of this.rows.get(id) ?? []) next.push(...stringsOf(r, []));
        } else {
          const rows = this.rows.get(id);
          if (rows === undefined) continue;
          visited.add(id);
          for (const r of rows) stringsOf(r, queue); // no object passed: same depth
        }
      }
      level = next.filter((id) => !visited.has(id));
    }
  }

  private soon(seen: Map<string, number>): Soon[] {
    return [...seen].map(([template, depth]) => ({ template, depth, cost: this.objects.get(template)?.cost?.money ?? 0 })).sort(bySoonest);
  }

  army(factionId: string): Soon[] {
    const f = this.rules.factions.find((x) => x.id === factionId);
    if (f === undefined) return [];
    const seen = new Map<string, number>();
    const visited = new Set<string>();
    const starts = [f.startingBuilding, ...f.startingUnits].filter((x): x is string => x !== null);
    this.walk(starts, factionId, seen, visited, 0);
    const deepest = (): number => Math.max(0, ...seen.values());
    this.walk(stringsOf(f, []).filter((id) => id !== factionId), factionId, seen, visited, deepest() + 1);
    const orphan = deepest() + 1;
    this.walk(this.rules.objects.filter((o) => o.faction === factionId).map((o) => o.id), factionId, seen, visited, orphan);
    return this.soon(seen);
  }

  /** A map's objects (its props included, whether the rules name them or not) and what they can bring. */
  map(templates: readonly string[]): Soon[] {
    const seen = new Map<string, number>();
    this.walk(templates, null, seen, new Set(), 0);
    for (const t of templates) if (!seen.has(t)) seen.set(t, 0);
    return this.soon(seen);
  }
}
