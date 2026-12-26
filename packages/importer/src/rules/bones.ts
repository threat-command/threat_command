// Bind-pose bones of the models the Milestone 5 dock and container configs read (decision M5-D2). EA keeps dock geometry in
// model bones (`DockStart`, `DockAction`, `DockEnd`, `DockWaiting01 ..`, a transport's `ExitBone`), found through
// `Drawable::getPristineBonePositions`: the bone's translation in the model's own space at the bind pose. This module reads
// those from the install through `@threat-command/formats`, before the (synchronous) mapping starts, and hands the mappers a plain lookup.
import { readW3d } from '@threat-command/formats';
import type { Vfs, W3dFile, W3dHierarchy } from '@threat-command/formats';
import { bindWorldMatrices } from '../convert/skinning';
import type { Diagnostic } from '../contracts';
import { resolveModel } from '../source/assetPaths';
import type { BoneLookup, ModelBones, ModuleLookup, RulesSource } from './contracts';
import { drawModels, modelsForConditions } from './map/components/shared';

/** The module-map types whose config reads bones (Milestone 6 adds the airfields' `parkingPlace`, the GLA milestone the stash's and Stinger Site's `SpawnPoint` bones). */
const BONE_TYPES = /^(dock|container|parkingPlace|productionExit\.spawnPoint)(\.|$)/;
/** A garrison reads its fire points from the model of each garrisoned damage state (gen.rules/4). */
const GARRISON_STATES = [['garrisoned'], ['garrisoned', 'damaged'], ['garrisoned', 'reallyDamaged']] as const;

/** The default-state model names (lower case) of every object that has a dock or container module. */
export function boneModelsByObject(source: RulesSource, modules: ModuleLookup): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const e of source.entries) {
    if (e.kind !== 'object') continue;
    if (!e.modules.some((m) => BONE_TYPES.test(modules(m.zh)?.type ?? ''))) continue;
    const models = drawModels(e);
    if (e.modules.some((m) => modules(m.zh)?.type === 'container.garrison')) {
      for (const state of GARRISON_STATES) for (const model of modelsForConditions(e, state)) if (!models.includes(model)) models.push(model);
    }
    out.set(e.name, models);
  }
  return out;
}

/** The hierarchy of a model: the one its HLOD names, found in the model's own file or in a file of that name. */
async function hierarchyOf(vfs: Vfs, language: string, model: string, file: W3dFile): Promise<W3dHierarchy | undefined> {
  const hlod = file.hlods.find((h) => h.name.toLowerCase() === model) ?? file.hlods[0];
  const name = (hlod?.hierarchyName ?? '').toLowerCase();
  if (name === '') return undefined;
  const own = file.hierarchies.find((h) => h.name.toLowerCase() === name);
  if (own) return own;
  const found = resolveModel(vfs, name, language);
  if (!found) return undefined;
  const other = readW3d(await vfs.read(found.vfsPath), found.vfsPath);
  return other.hierarchies.find((h) => h.name.toLowerCase() === name);
}

/**
 * Reads the bones of `models` (INI model names, lower case). A model with no file or no hierarchy has no bones (as in the
 * game: the lookup finds nothing and the position stays zero). Sorted, so the result does not depend on set order.
 */
export async function loadBones(vfs: Vfs, language: string, models: Iterable<string>, diagnostics: Diagnostic[] = []): Promise<BoneLookup> {
  const table = new Map<string, ModelBones>();
  for (const model of [...new Set(models)].sort()) {
    const found = resolveModel(vfs, model, language);
    if (!found) {
      diagnostics.push({ severity: 'warning', code: 'bones-no-model', message: `model ${model} is not in the install; its bones are empty` });
      table.set(model, new Map());
      continue;
    }
    const file = readW3d(await vfs.read(found.vfsPath), found.vfsPath);
    const h = await hierarchyOf(vfs, language, model, file);
    const bones = new Map<string, { x: number; y: number; z: number }>();
    if (h) {
      const scratch: Diagnostic[] = [];
      const world = bindWorldMatrices(h, scratch);
      h.pivots.forEach((p, i) => {
        const m = world[i] as ArrayLike<number>;
        const key = p.name.toLowerCase();
        // the first pivot of a name wins (a W3D hierarchy lists each bone once; duplicates are an asset error)
        if (!bones.has(key)) bones.set(key, { x: m[12] as number, y: m[13] as number, z: m[14] as number });
      });
    }
    table.set(model, bones);
  }
  return (model) => table.get(model.toLowerCase());
}
