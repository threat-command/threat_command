import { blocks, parseIni } from '@threat-command/formats';
import type { IniBlock, IniDocument } from '@threat-command/formats';
import { parseDrawModule } from '../../src/ini/drawModules';
import type { DrawModuleData } from '../../src/ini/drawModules';

/** Parses INI text and asserts it is well formed (no diagnostics), so tests fail on typos in fixtures. */
export function ini(text: string, file = 'test.ini'): IniDocument {
  const doc = parseIni(text, file);
  if (doc.diagnostics.length > 0) throw new Error(`fixture INI has diagnostics: ${JSON.stringify(doc.diagnostics)}`);
  return doc;
}

/** The first top-level block of a fixture. */
export function firstBlock(text: string): IniBlock {
  const b = ini(text).blocks[0];
  if (!b) throw new Error('fixture has no block');
  return b;
}

/**
 * The `Draw` block of a fixture written as `Draw = <type> <tag> ... End`. It is wrapped in an `Object`
 * (a bare Draw is not a legal top-level block), so line 1 of the module text is line 2 of the file.
 */
export function drawBlock(moduleText: string): IniBlock {
  const draws = blocks(firstBlock(`Object Fixture\n${moduleText}\nEnd\n`), 'Draw');
  if (!draws[0]) throw new Error('fixture has no Draw');
  return draws[0];
}

/** Wraps `body` (module contents) in `Draw = <type> ModuleTag_01 ... End` and parses it as a draw module. */
export function draw(body: string, type = 'W3DModelDraw', tag = 'ModuleTag_01'): DrawModuleData {
  return parseDrawModule(drawBlock(`Draw = ${type} ${tag}\n${body}\nEnd`), 'test.ini');
}

export const errorCodes = (m: DrawModuleData): string[] => m.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
