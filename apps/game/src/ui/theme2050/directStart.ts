// Direct-start links with a map (`?game=2050&mapseed=7`, `&mapcore=s1-first-light`) play on the 2050 shell's own start, so the page wears the 2050 theme and HUD like a game started from the menu.
// Links that carry any other direct-start parameter (`mapsettings`, `rules`, `autopilot`, `scenario`) keep the old start (games/native2050.ts, the fixture placeholder).
import { defaultForm, defaultSizeFor } from '../../editor/ui/generate';
import type { MapSizeId } from '../../editor/ui/generate';
import { seasonOf } from '@threat-command/packs';
import { biome2050Of } from './maps';
import { sideInfo } from '@threat-command/client/ui/skirmishChoice';
import { noRushOf, setNoRush } from '@threat-command/client/ui/skirmishSetup';
import type { SlotChoice } from '@threat-command/client/ui/skirmishSetup';
import type { GeneralEntry } from '@threat-command/client/content/contentSet';
import { generalFromParam } from './modeView';
import { newSetup } from './setupModel';
import type { Setup2050 } from './setupModel';

const OTHER_DIRECT = ['mapsettings', 'rules', 'autopilot', 'scenario'] as const;

/** Whether the link names a map and nothing else that starts a game another way. */
export function isDirectMapStart(params: URLSearchParams): boolean {
  return (params.has('mapseed') || params.has('mapcore')) && !OTHER_DIRECT.some((k) => params.has(k));
}

/**
 * The shell's setup for a direct-start link: you against a Medium AI on the named core map (`mapcore` wins) or on the map generated from `mapseed` (`&mapsize=S|M|L|XL`, default Medium; `&mapbiome=u2050.arid`, default temperate; `&mapseason=autumn|winter`, default summer).
 * `&general=<key>` (`standard` or a general of your faction) sets your slot's general, for QA and test saves, and `&norush=<1|3|5|10>` the minutes the AI does not attack; `generals` is the game's list (`activeContentSet().generals`).
 */
export async function directSetup(params: URLSearchParams, coreStarts: (slug: string) => Promise<number>, generals: readonly GeneralEntry[] = []): Promise<Setup2050> {
  const map = await directMap(params, coreStarts);
  const made = { ...map, model: setNoRush(map.model, noRushOf(params.get('norush'))) };
  const raw = params.get('general');
  if (raw === null) return made;
  const general = generalFromParam(raw, sideInfo((made.model.slots[0] as SlotChoice).side).faction, generals) ?? 'standard'; // raw is not null here, so neither is the result
  return { ...made, generals: made.model.slots.map((_, i) => (i === 0 ? general : '')) };
}

async function directMap(params: URLSearchParams, coreStarts: (slug: string) => Promise<number>): Promise<Setup2050> {
  const core = params.get('mapcore');
  if (core !== null) return newSetup({ source: 'core', slug: core }, await coreStarts(core));
  const seedParam = params.get('mapseed') as string;
  const seed = Number(seedParam);
  if (seedParam === '' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error(`?mapseed=${seedParam} is not a seed (an integer 0..4294967295)`);
  const size = params.get('mapsize');
  const sized: MapSizeId = size === 'S' || size === 'M' || size === 'L' || size === 'XL' ? size : defaultSizeFor(2);
  const season = seasonOf(params.get('mapseason'));
  return newSetup({ source: 'generate', form: { ...defaultForm(seed, biome2050Of(params.get('mapbiome'))), roads: 'some', size: sized, ...(season === 'summer' ? {} : { season }) } }, 2);
}
