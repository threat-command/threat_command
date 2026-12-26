import { field } from '@threat-command/formats';
import type { IniDocument, Vfs } from '@threat-command/formats';
import type { Diagnostic } from '../contracts';
import { diagError } from '../diagnostics';
import { fromIniDiagnostic, readIni } from './iniFiles';

export interface PlayerTemplate {
  /** template name, e.g. 'FactionAmericaLaserGeneral' */
  id: string;
  /** the `Side` objects refer to, e.g. 'AmericaLaserGeneral' */
  side: string;
  /** engine faction: 'usa' | 'china' | 'gla', or the lowercase side ('civilian', 'observer') */
  baseSide: string;
  playable: boolean;
  /** CSF label of `DisplayName`, e.g. 'INI:FactionAmerica' */
  displayNameLabel: string | null;
}

const BASE_SIDES: Readonly<Record<string, string>> = { usa: 'usa', china: 'china', gla: 'gla' };

export function parsePlayerTemplates(docs: readonly IniDocument[]): { templates: PlayerTemplate[]; diagnostics: Diagnostic[] } {
  const templates: PlayerTemplate[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const doc of docs) {
    for (const d of doc.diagnostics) diagnostics.push(fromIniDiagnostic(d));
    for (const block of doc.blocks) {
      if (block.type.toLowerCase() !== 'playertemplate') continue;
      const id = block.args[0];
      const side = field(block, 'Side')?.values[0];
      if (id === undefined || side === undefined) {
        diagnostics.push(diagError('bad-player-template', 'PlayerTemplate needs a name and a Side', { file: doc.file, line: block.line }));
        continue;
      }
      const rawBase = field(block, 'BaseSide')?.values[0];
      const baseSide = rawBase === undefined ? side.toLowerCase() : (BASE_SIDES[rawBase.toLowerCase()] ?? rawBase.toLowerCase());
      templates.push({
        id,
        side,
        baseSide,
        playable: /^(yes|true|1)$/i.test(field(block, 'PlayableSide')?.values[0] ?? ''),
        displayNameLabel: field(block, 'DisplayName')?.values[0] ?? null,
      });
    }
  }
  return { templates, diagnostics };
}

export async function loadPlayerTemplates(vfs: Vfs): Promise<{ templates: PlayerTemplate[]; diagnostics: Diagnostic[] }> {
  const doc = await readIni(vfs, 'data/ini/playertemplate.ini');
  return parsePlayerTemplates(doc ? [doc] : []);
}

/** The first template declaring `side` (case-insensitive), as `PlayerTemplateStore` resolves an object's Side. */
export function templateForSide(templates: readonly PlayerTemplate[], side: string): PlayerTemplate | undefined {
  const s = side.toLowerCase();
  return templates.find((t) => t.side.toLowerCase() === s);
}
