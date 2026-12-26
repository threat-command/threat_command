// Which visual state a placed object shows on a given map. Pure; no Babylon.
//
// EA's rule (verified): a drawable's model-condition flags always carry NIGHT when the time of day is night and SNOW when the weather is
// snowy, because stock GameData.ini sets ForceModelsToFollowTimeOfDay and ForceModelsToFollowWeather to Yes (Object.cpp:2993-3004,
// GameData.ini:185-186), and an object's own map properties can set the same bits (Object.cpp updateObjValuesFromMapProperties 3603-3633).
// W3DModelDrawModuleData::findBestInfo (W3DModelDraw.cpp:1708) removes the part's ignored conditions and calls SparseMatchFinder::findBestInfoSlow
// (SparseMatchFinder.h:123-186): over all states in file order, and within a state over its OR'd condition sets from LAST to FIRST, pick the set
// with the most flags in common with the object's flags; ties go to the set with the fewest flags the object does not have; if still tied the
// first one found stays.
import type { TimeOfDayV0, VisualPartV0 } from '@threat-command/packs';
import { chooseDefaultState } from '../render/stateLogic';

export interface MapWeatherInput {
  weather: 'normal' | 'snowy';
  timeOfDay: TimeOfDayV0;
  /** The placed object's own snow / night flags (MapObjectV0.snowModels / nightModels). */
  objectSnow?: boolean | null;
  objectNight?: boolean | null;
}

/** The engine condition names the map puts on an object. */
export function mapConditions(i: MapWeatherInput): Set<string> {
  const out = new Set<string>();
  // The object's own flag overrides the map's (Object.cpp:3603): true forces the condition on, false forces it off, null/undefined leaves it.
  if (i.objectSnow ?? i.weather === 'snowy') out.add('snow');
  if (i.objectNight ?? i.timeOfDay === 'night') out.add('night');
  return out;
}

/** Index of the state EA would pick for `active`; -1 for a part with no states. With no active conditions this is the part's default state. */
export function bestStateIndex(part: Pick<VisualPartV0, 'states' | 'ignoreConditions' | 'defaultState'>, active: ReadonlySet<string>): number {
  if (part.states.length === 0) return -1;
  const ignored = new Set(part.ignoreConditions);
  const bits = new Set([...active].filter((c) => !ignored.has(c)));
  if (bits.size === 0) return chooseDefaultState(part);
  let result = -1;
  let bestYes = 0;
  let bestExtra = 999;
  part.states.forEach((state, index) => {
    for (let i = state.conditions.length - 1; i >= 0; i--) {
      const set = state.conditions[i] as string[];
      const yes = set.filter((c) => bits.has(c)).length;
      const extra = set.filter((c) => !bits.has(c)).length;
      if (yes > bestYes || (yes >= bestYes && extra < bestExtra)) {
        result = index;
        bestYes = yes;
        bestExtra = extra;
      }
    }
  });
  return result < 0 ? chooseDefaultState(part) : result;
}

/**
 * The condition words every drawable carries on this map, sim-spawned objects included (`ForceModelsToFollowTimeOfDay` / `ForceModelsToFollowWeather`, Object.cpp:2993-3004):
 * NIGHT at night, SNOW on a snowy map. The snapshot's own words come from the sim, which does not know the map's look, so the unit layer ORs these in.
 * `bit` maps a condition name to its index in the condition words.
 */
export function forcedConditionWords(i: MapWeatherInput, bit: (name: string) => number | undefined, words = 4): Uint32Array | null {
  const out = new Uint32Array(words);
  let any = false;
  for (const name of mapConditions({ weather: i.weather, timeOfDay: i.timeOfDay })) {
    const b = bit(name);
    if (b === undefined) continue;
    out[b >> 5] = ((out[b >> 5] ?? 0) | (1 << (b & 31))) >>> 0;
    any = true;
  }
  return any ? out : null;
}

/** `a | b` word by word into `out` (a scratch array of the same length); `a` itself when there is nothing to add. */
export function orConditionWords(a: Uint32Array, forced: Uint32Array | null, out: Uint32Array): Uint32Array {
  if (forced === null) return a;
  for (let w = 0; w < a.length; w++) out[w] = ((a[w] ?? 0) | (forced[w] ?? 0)) >>> 0;
  return out;
}
