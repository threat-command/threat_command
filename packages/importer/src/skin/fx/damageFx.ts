// Owner: WP-A (Particles and FX). Stub of the Look milestone phase 0: returns a valid, empty document until WP-A fills it (docs/plans/milestone-look.md WP-A, docs/formats/fx.md).
// Filled by WP-A: `zh-skin/fx/damage.json` (gen.damage-fx/0): every `DamageFX` of DamageFX.ini (11 in stock). One row per line of a template, in file order: EA applies the
// lines one after another to a (veterancy, damage type) table (`DamageFX::parseAmount / parseMajorFXList / parseMinorFXList / parseTime`, DamageFX.cpp:173-257; a `DEFAULT` damage type
// writes every type, the plain keys write every veterancy level), so the runtime replays the rows to resolve a cell and the order is part of the data.
import type { IniDocument } from '@threat-command/formats';
import type { DamageFxRowV0, DamageFxV0, DamageFxV0Template, FxVeterancyV0 } from '@threat-command/packs';
import { readIni } from '../../ini/iniFiles';
import { DAMAGE_TYPES } from '../../rules/map/names';
import type { SkinBuildContext } from '../docs';
import { FxIssues, indexOfName, msToTicksCeil, real } from './iniFx';

/** `TheVeterancyNames` (GameCommon / Player): the INI spellings in level order. */
export const VETERANCY_INI = ['REGULAR', 'VETERAN', 'ELITE', 'HEROIC'] as const;
const VET: readonly FxVeterancyV0[] = ['regular', 'veteran', 'elite', 'heroic'];

export function parseDamageFx(docs: readonly IniDocument[], issues: FxIssues): DamageFxV0 {
  const byName = new Map<string, DamageFxV0Template>();
  for (const doc of docs) {
    for (const block of doc.blocks) {
      if (block.type.toLowerCase() !== 'damagefx') continue;
      const name = block.args[0];
      if (name === undefined) { issues.error('damagefx-without-name', 'DamageFX has no name', doc.file, block.line); continue; }
      const rows: DamageFxRowV0[] = [];
      for (const e of block.entries) {
        if (e.kind === 'block') { issues.error('unknown-damagefx-block', `DamageFX ${name}: unexpected block ${e.type}`, doc.file, e.line); continue; }
        const key = e.key.toLowerCase();
        const perVet = key.startsWith('veterancy');
        const base = perVet ? key.slice('veterancy'.length) : key;
        if (!['amountformajorfx', 'majorfx', 'minorfx', 'throttletime'].includes(base)) { issues.error('unknown-damagefx-key', `DamageFX ${name}: unknown key ${e.key}`, doc.file, e.line); continue; }
        let at = 0;
        let veterancy: DamageFxRowV0['veterancy'] = 'all';
        if (perVet) {
          const i = indexOfName(VETERANCY_INI, e.values[0]);
          if (i < 0) { issues.error('bad-veterancy', `DamageFX ${name}.${e.key}: "${e.values[0] ?? ''}" is not a veterancy level`, doc.file, e.line); continue; }
          veterancy = VET[i] as FxVeterancyV0;
          at = 1;
        }
        const damageName = e.values[at];
        if (damageName === undefined) { issues.error('bad-damagefx-line', `DamageFX ${name}.${e.key}: no damage type`, doc.file, e.line); continue; }
        const damageType = damageName.toLowerCase() === 'default' ? 'default' : DAMAGE_TYPES.engine(damageName);
        if (damageType === undefined) { issues.error('bad-damage-type', `DamageFX ${name}.${e.key}: "${damageName}" is not a damage type`, doc.file, e.line); continue; }
        const row: DamageFxRowV0 = { veterancy, damageType, amountForMajor: null, majorFx: null, minorFx: null, throttleTicks: null };
        const arg = e.values[at + 1];
        if (arg === undefined) { issues.error('bad-damagefx-line', `DamageFX ${name}.${e.key}: no value`, doc.file, e.line); continue; }
        if (base === 'amountformajorfx') {
          const n = real(arg);
          if (Number.isNaN(n)) { issues.error('bad-number', `DamageFX ${name}.${e.key}: not a number "${arg}"`, doc.file, e.line); continue; }
          row.amountForMajor = n;
        } else if (base === 'throttletime') {
          const n = real(arg);
          if (Number.isNaN(n)) { issues.error('bad-number', `DamageFX ${name}.${e.key}: not a number "${arg}"`, doc.file, e.line); continue; }
          row.throttleTicks = msToTicksCeil(Math.trunc(n));
        } else if (base === 'majorfx') row.majorFx = arg;
        else row.minorFx = arg;
        rows.push(row);
      }
      // a redefinition clears and refills the template (DamageFXStore::parseDamageFXDefinition)
      byName.set(name.toLowerCase(), { id: name, rows });
    }
  }
  const templates = [...byName.values()].sort((a, b) => (a.id.toLowerCase() < b.id.toLowerCase() ? -1 : a.id.toLowerCase() > b.id.toLowerCase() ? 1 : 0));
  return { schema: 'gen.damage-fx/0', templates };
}

export async function buildDamageFx(ctx: SkinBuildContext): Promise<DamageFxV0> {
  const issues = new FxIssues();
  const doc = await readIni(ctx.data.vfs, 'data/ini/damagefx.ini');
  if (doc === undefined) return { schema: 'gen.damage-fx/0', templates: [] };
  for (const d of doc.diagnostics) if (d.severity === 'error') issues.error(d.code, d.message, d.file, d.line);
  const out = parseDamageFx([doc], issues);
  issues.throwIfErrors('DamageFX.ini');
  return out;
}
