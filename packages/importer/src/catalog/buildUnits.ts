import { parseCsf } from '@threat-command/formats';
import type { CsfTable, Vfs } from '@threat-command/formats';
import type { FactionV0, UnitV0, UnitsFileV0 } from '@threat-command/packs';
import type { Diagnostic } from '../contracts';
import { diagWarning } from '../diagnostics';
import { toEngineCondition } from '../ini/conditions';
import { loadObjectIndex } from '../ini/objects';
import type { ObjectIndex } from '../ini/objects';
import { loadPlayerTemplates, templateForSide } from '../ini/playerTemplates';
import type { PlayerTemplate } from '../ini/playerTemplates';

/*
 * The rules slice (plan section 5.3): factions and units straight from the INI.
 *   faction  = Object.Side -> PlayerTemplate.Side -> BaseSide
 *   general  = that PlayerTemplate ('zh.' + its name)
 * No file-name tables are needed.
 */

const CATEGORY_BY_SORTING: Readonly<Record<string, string>> = {
  VEHICLE: 'vehicle',
  INFANTRY: 'infantry',
  STRUCTURE: 'structure',
  SYSTEM: 'system',
  SHRUBBERY: 'shrubbery',
  MISC_MAN_MADE: 'misc',
  MISC_NATURAL: 'misc',
  DEBRIS: 'debris',
};

/** The Side of the base template of each faction ('America' is the stock USA template). */
const BASE_TEMPLATE_SIDE: Readonly<Record<string, string>> = { usa: 'america', china: 'china', gla: 'gla' };

export interface CatalogInput {
  objects: ObjectIndex;
  playerTemplates: readonly PlayerTemplate[];
  /** the game's string table; null when unavailable (labels become null) */
  text: CsfTable | null;
}

export function categoryOf(editorSorting: string | undefined, kindOf: readonly string[]): string {
  if (kindOf.some((k) => k.toUpperCase() === 'AIRCRAFT')) return 'aircraft';
  return CATEGORY_BY_SORTING[(editorSorting ?? '').toUpperCase()] ?? 'other';
}

export function buildUnits(input: CatalogInput): { file: UnitsFileV0; diagnostics: Diagnostic[] } {
  const { objects, playerTemplates, text } = input;
  const diagnostics: Diagnostic[] = [];
  const label = (key: string | undefined, where: { file: string; line: number }): string | null => {
    if (key === undefined) return null;
    const s = text?.get(key);
    if (s === undefined) {
      if (text) diagnostics.push(diagWarning('missing-label', `no string for ${key}`, where));
      return null;
    }
    return s;
  };

  const factions: FactionV0[] = playerTemplates.map((t) => ({
    id: `zh.${t.id}`,
    label: t.displayNameLabel === null ? null : (text?.get(t.displayNameLabel) ?? null),
    faction: t.baseSide,
    isBase: BASE_TEMPLATE_SIDE[t.baseSide] !== undefined ? t.side.toLowerCase() === BASE_TEMPLATE_SIDE[t.baseSide] : t.side.toLowerCase() === t.baseSide,
    playable: t.playable,
  }));

  const units: UnitV0[] = [];
  for (const thing of objects.things) {
    if (objects.drawBlocks(thing).length === 0) continue;
    const fields = objects.fieldsOf(thing);
    const where = { file: thing.file, line: thing.line };
    const side = fields.get('side')?.values[0];
    const template = side === undefined ? undefined : templateForSide(playerTemplates, side);
    if (!template) {
      diagnostics.push(diagWarning('unknown-side', `${thing.name}: Side ${side ?? '(none)'} matches no PlayerTemplate`, where));
    }
    const kindOf = fields.get('kindof')?.values ?? [];
    units.push({
      id: `zh.${thing.name}`,
      label: label(fields.get('displayname')?.values[0], where),
      faction: template?.baseSide ?? 'unknown',
      general: template ? `zh.${template.id}` : 'unknown',
      category: categoryOf(fields.get('editorsorting')?.values[0], kindOf),
      kinds: kindOf.map(toEngineCondition),
      variations: (fields.get('buildvariations')?.values ?? []).map((v) => `zh.${v}`),
    });
  }
  return { file: { schema: 'gen.units/0', factions, units }, diagnostics };
}

export interface ObjectCatalog extends CatalogInput {
  diagnostics: Diagnostic[];
}

/** Loads Default/Object, Object/*, PlayerTemplate and the CSF strings for `language` from the VFS. */
export async function loadObjectCatalog(vfs: Vfs, language = 'English'): Promise<ObjectCatalog> {
  const objects = await loadObjectIndex(vfs);
  const pt = await loadPlayerTemplates(vfs);
  const diagnostics: Diagnostic[] = [...objects.diagnostics, ...pt.diagnostics];

  let text: CsfTable | null = null;
  const csfPath = `data/${language.toLowerCase()}/generals.csf`;
  if (vfs.get(csfPath)) {
    try {
      text = parseCsf(await vfs.read(csfPath));
    } catch (e) {
      diagnostics.push(diagWarning('bad-csf', `${csfPath}: ${(e as Error).message}`, { file: csfPath }));
    }
  } else {
    diagnostics.push(diagWarning('missing-csf', `${csfPath} not found; labels will be null`));
  }
  return { objects, playerTemplates: pt.templates, text, diagnostics };
}
