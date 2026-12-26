// Requirements (docs/plans/two-paths.md 5.2 and 5.3): which archives of the player's copy a game needs. A game manifest lists layers, top first; each engine content slot
// resolves at the first layer that provides it, and the slots left to the `install` layer are the importer's work list. The importer owns the slot -> archive catalogue,
// because only the importer knows which archive of EA's data feeds which slot. The Zero Hour game is pure: no pack layer provides anything, so it requires everything.
// The code path for packs that DO provide slots exists and is tested (a remastered-units pack would drop the model and texture archives from the list).
import { logicalArchiveName } from './knownInstalls';

/** The slice of a `gen.game/0` manifest the requirement resolver reads (`content/games/<id>.json`). */
export interface GameManifestLike {
  schema: 'gen.game/0';
  id: string;
  layers: readonly ({ pack: string; optional?: boolean } | { install: string; profile?: string })[];
}

/** One content slot of the Zero Hour install layer and the archives that feed it. Names are lowercase logical names (a `.stock.bak` or `.bak` stands in for the plain name). */
export interface SlotSpec {
  slot: string;
  /** What the player reads in a message: "the skirmish maps". */
  label: string;
  /** Missing a critical slot blocks the install; a missing non-critical one degrades (placeholders, tones, readable ids). */
  critical: boolean;
  /** Archives in the Zero Hour folder / in the base Generals folder; a slot is satisfied when ANY archive of ANY list is present, except that a critical slot lists its must-haves in `must`. */
  zh: readonly string[];
  base: readonly string[];
  /** Archives (logical names, `base:` prefix for the base game) that must all be present for the slot to count as complete. */
  must: readonly string[];
}

export const ZH_SLOTS: readonly SlotSpec[] = [
  { slot: 'rules', label: 'the game rules (the INI files)', critical: true, zh: ['inizh.big', 'patchini.big', 'patchzh.big'], base: ['ini.big'], must: ['inizh.big', 'base:ini.big'] },
  { slot: 'maps', label: 'the skirmish maps', critical: true, zh: ['mapszh.big'], base: ['maps.big'], must: ['mapszh.big'] },
  { slot: 'skin.models', label: 'the unit and building models', critical: false, zh: ['w3dzh.big', 'w3denglishzh.big'], base: ['w3d.big'], must: ['w3dzh.big'] },
  { slot: 'skin.textures', label: 'the textures', critical: false, zh: ['textureszh.big'], base: ['textures.big'], must: ['textureszh.big'] },
  { slot: 'world.terrain', label: 'the terrain textures', critical: false, zh: ['terrainzh.big'], base: ['terrain.big'], must: ['terrainzh.big'] },
  { slot: 'ui.layout', label: 'the menu and control bar layouts', critical: false, zh: ['windowzh.big', 'patchwindow.big'], base: ['window.big'], must: [] },
  { slot: 'ui.strings', label: 'the names and text', critical: false, zh: ['englishzh.big'], base: ['english.big'], must: [] },
  { slot: 'audio.effects', label: 'the sound effects and voices', critical: false, zh: ['audiozh.big', 'audioenglishzh.big', 'speechzh.big'], base: ['audio.big', 'audioenglish.big', 'speech.big'], must: [] },
  { slot: 'audio.music', label: 'the music', critical: false, zh: ['musiczh.big', 'music.big'], base: ['music.big'], must: [] },
];

/** Packs already known to provide some slots (computed from their files elsewhere); an empty record means nothing but the install provides anything. */
export type PackProvides = Readonly<Record<string, readonly string[]>>;

export interface RequirementRow {
  slot: string;
  /** a pack id, or `install` */
  providedBy: string;
  critical: boolean;
  label: string;
  /** For an `install` row: the archives it reads (logical names, `base:` prefixed for the base game). */
  archives: readonly string[];
}

export interface RequirementPlan {
  game: string;
  rows: readonly RequirementRow[];
  /** The union of the install rows' archives: the read set. */
  archives: readonly string[];
}

/** Walks the layers top-down; a slot goes to the first pack that provides it, else to the `install` layer if the manifest has one, else it is unresolved (providedBy `none`). */
export function resolveRequirements(game: GameManifestLike, provides: PackProvides = {}, slots: readonly SlotSpec[] = ZH_SLOTS): RequirementPlan {
  const rows: RequirementRow[] = [];
  const hasInstall = game.layers.some((l) => 'install' in l);
  for (const spec of slots) {
    let by: string | null = null;
    for (const layer of game.layers) {
      if ('pack' in layer && (provides[layer.pack] ?? []).includes(spec.slot)) { by = layer.pack; break; }
      if ('install' in layer) { by = 'install'; break; }
    }
    if (by === null || (by === 'install' && !hasInstall)) by = 'none';
    const archives = by === 'install' ? [...spec.zh, ...spec.base.map((b) => `base:${b}`)] : [];
    rows.push({ slot: spec.slot, providedBy: by, critical: spec.critical, label: spec.label, archives });
  }
  const union = [...new Set(rows.flatMap((r) => r.archives))].sort();
  return { game: game.id, rows, archives: union };
}

export interface MissingSlot { slot: string; label: string; critical: boolean; missing: string[]; message: string }

/** EA's file names in their own case, for messages about archives the copy does not have. */
const CANON: Readonly<Record<string, string>> = Object.fromEntries(
  ['INIZH.big', 'PatchINI.big', 'PatchZH.big', 'INI.big', 'MapsZH.big', 'maps.big', 'W3DZH.big', 'W3DEnglishZH.big', 'W3D.big', 'TexturesZH.big', 'Textures.big', 'TerrainZH.big', 'Terrain.big',
    'WindowZH.big', 'PatchWindow.big', 'Window.big', 'EnglishZH.big', 'English.big', 'AudioZH.big', 'AudioEnglishZH.big', 'SpeechZH.big', 'Audio.big', 'AudioEnglish.big', 'Speech.big',
    'MusicZH.big', 'Music.big'].map((n) => [n.toLowerCase(), n]),
);

const display = (logical: string, present: readonly string[]): string => {
  const bare = logical.replace(/^base:/, '');
  const hit = present.find((p) => logicalArchiveName(p) === bare);
  return hit ?? CANON[bare] ?? bare;
};

/**
 * Checks a plan against the archives the player's copy has. `present` are file names of the Zero Hour folder and `presentBase` those of the base game's folder.
 * A slot is missing when one of its `must` archives is absent (the plan's rule: critical gives a block, non-critical degrades), or, for a slot with no `must`, when none of its archives is present.
 */
export function missingSlots(plan: RequirementPlan, present: readonly string[], presentBase: readonly string[], slots: readonly SlotSpec[] = ZH_SLOTS): MissingSlot[] {
  const have = new Set(present.map(logicalArchiveName));
  const haveBase = new Set(presentBase.map(logicalArchiveName));
  const out: MissingSlot[] = [];
  for (const row of plan.rows) {
    if (row.providedBy !== 'install') continue;
    const spec = slots.find((s) => s.slot === row.slot);
    if (spec === undefined) continue;
    const has = (name: string): boolean => (name.startsWith('base:') ? haveBase.has(name.slice(5)) : have.has(name));
    const missing = spec.must.length > 0 ? spec.must.filter((m) => !has(m)) : row.archives.some(has) ? [] : [row.archives[0] as string];
    if (missing.length === 0) continue;
    const names = missing.map((m) => display(m, m.startsWith('base:') ? presentBase : present));
    const where = names.map((n) => `\`${n}\``).join(', ');
    const verb = spec.critical
      ? `Your copy is missing ${where}, which holds ${spec.label}. Point at the full Zero Hour folder, or drop ${names.length === 1 ? 'that file' : 'those files'} here.`
      : `${where} (${spec.label}) is not in your copy: those parts show as stand-ins.`;
    out.push({ slot: spec.slot, label: spec.label, critical: spec.critical, missing, message: verb });
  }
  return out;
}
