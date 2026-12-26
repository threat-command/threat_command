// Where units come from. The viewer only ever sees `LoadedUnit`: validated visual states plus a
// PackSource for the unit's skin pack. Stub pack and importer worker both produce that.
import type { Diagnostic } from '@threat-command/importer';
import {
  MemoryPackSource, formatIssues, validateBindings, validateUnits,
  type PackSource, type SkinBindingsV0, type UnitsFileV0, type VisualStatesV1,
} from '@threat-command/packs';
import { parseVisualStates } from '../render/visualStatesCompat';
import type { WorkerClient } from '../worker/client';

export interface LoadedUnit {
  id: string;
  visualStates: VisualStatesV1;
  /** Reads files of the SKIN pack (paths as written in visualStates, e.g. 'models/x.glb'). */
  pack: PackSource;
  /** Importer diagnostics for this unit (empty for the stub pack). */
  diagnostics: Diagnostic[];
}

export interface UnitSource {
  readonly label: string;
  units(onProgress?: (text: string) => void): Promise<UnitsFileV0>;
  load(id: string, onProgress?: (text: string) => void): Promise<LoadedUnit>;
}

const dec = new TextDecoder();

/** Reads and validates bindings.json -> visual-states/<id>.json from a skin pack. */
export async function loadVisualStates(pack: PackSource, bindings: SkinBindingsV0, id: string): Promise<VisualStatesV1> {
  const binding = bindings.bindings[id];
  if (!binding) throw new Error(`no skin binding for unit "${id}"`);
  const parsed: unknown = JSON.parse(dec.decode(await pack.read(binding.visualStates)));
  return parseVisualStates(parsed, `"${id}"`);
}

export class PackUnitSource implements UnitSource {
  constructor(readonly label: string, private readonly unitsFile: UnitsFileV0, private readonly bindings: SkinBindingsV0, private readonly pack: PackSource) {
    for (const [what, r] of [['units', validateUnits(unitsFile)], ['bindings', validateBindings(bindings)]] as const) {
      if (!r.ok) throw new Error(`invalid ${what}:\n${formatIssues(r.errors)}`);
    }
  }
  async units(): Promise<UnitsFileV0> { return this.unitsFile; }
  async load(id: string): Promise<LoadedUnit> {
    return { id, visualStates: await loadVisualStates(this.pack, this.bindings, id), pack: this.pack, diagnostics: [] };
  }
}

/**
 * Opens a prebuilt pack whose root holds `units.json` and `bindings.json` (a unit pack, or a skin pack
 * written next to its catalog). Both files are validated by the PackUnitSource constructor.
 */
export async function openPackSource(label: string, pack: PackSource): Promise<PackUnitSource> {
  const read = async (path: string): Promise<unknown> => {
    let text: string;
    try { text = dec.decode(await pack.read(path)); } catch (e) {
      throw new Error(`${label}: cannot read ${path}: ${e instanceof Error ? e.message : String(e)}`);
    }
    // A dev server answers a missing file with its index.html, which is the usual sign of a wrong pack URL.
    if (text.trimStart().startsWith('<')) throw new Error(`${label}: cannot read ${path}: got an HTML page instead of JSON (is the pack URL right?)`);
    try { return JSON.parse(text); } catch (e) {
      throw new Error(`${label}: cannot read ${path}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  return new PackUnitSource(label, await read('units.json') as UnitsFileV0, await read('bindings.json') as SkinBindingsV0, pack);
}

/** Several unit sources presented as one list (Compare mode opens a few packs as the right-hand side). The first source listing an id owns it. */
export class MergedUnitSource implements UnitSource {
  private readonly owner = new Map<string, UnitSource>();
  constructor(readonly label: string, private readonly sources: readonly UnitSource[]) {}

  async units(onProgress?: (text: string) => void): Promise<UnitsFileV0> {
    this.owner.clear();
    const units: UnitsFileV0['units'] = [];
    const factions: UnitsFileV0['factions'] = [];
    for (const src of this.sources) {
      const file = await src.units(onProgress);
      for (const f of file.factions) if (!factions.some((x) => x.id === f.id)) factions.push(f);
      for (const u of file.units) if (!this.owner.has(u.id)) { this.owner.set(u.id, src); units.push(u); }
    }
    return { schema: 'gen.units/0', factions, units };
  }

  load(id: string, onProgress?: (text: string) => void): Promise<LoadedUnit> {
    const src = this.owner.get(id);
    if (!src) return Promise.reject(new Error(`unit ${id} is not in any of the packs`));
    return src.load(id, onProgress);
  }
}

/**
 * Units converted on demand by the import worker; files accumulate in one in-memory skin pack. The pack can be shared with the map source
 * (the worker de-duplicates files across both, so both must read the same pack).
 */
export class WorkerUnitSource implements UnitSource {
  private readonly pack: MemoryPackSource;
  private bindings: SkinBindingsV0 | null = null;
  constructor(readonly label: string, private readonly client: WorkerClient, pack: MemoryPackSource = new MemoryPackSource()) { this.pack = pack; }

  async units(onProgress?: (text: string) => void): Promise<UnitsFileV0> {
    const { units, bindings } = await this.client.units((p) => onProgress?.(`${p.phase}...`));
    const u = validateUnits(units);
    const b = validateBindings(bindings);
    if (!u.ok) throw new Error(`worker returned invalid units:\n${formatIssues(u.errors)}`);
    if (!b.ok) throw new Error(`worker returned invalid bindings:\n${formatIssues(b.errors)}`);
    this.bindings = bindings;
    return units;
  }

  async load(id: string, onProgress?: (text: string) => void): Promise<LoadedUnit> {
    if (!this.bindings) throw new Error('units() must be called before load()');
    const { files, diagnostics } = await this.client.convertUnit(id, (p) => onProgress?.(`${p.phase} ${p.done}/${p.total}`));
    for (const [path, buf] of files) this.pack.set(path, buf);
    return { id, visualStates: await loadVisualStates(this.pack, this.bindings, id), pack: this.pack, diagnostics };
  }
}
