import { ZERO_HOUR_INI_SYNTAX, decodeIniText, parseIni } from '@threat-command/formats';
import type { IniDiagnostic, IniDocument, IniSyntax, Vfs } from '@threat-command/formats';
import type { Diagnostic } from '../contracts';

export function fromIniDiagnostic(d: IniDiagnostic): Diagnostic {
  return { severity: d.severity, code: d.code, message: d.message, file: d.file, line: d.line };
}

/**
 * AIData.ini nests blocks whose first line has an argument (`SideInfo America`, `SkirmishBuildList America`,
 * `Structure AmericaPowerPlant`), which the object-oriented default syntax would read as fields.
 */
export const AI_DATA_INI_SYNTAX: IniSyntax = {
  ...ZERO_HOUR_INI_SYNTAX,
  openersWithArgs: new Set([...ZERO_HOUR_INI_SYNTAX.openersWithArgs, 'sideinfo', 'skirmishbuildlist', 'structure']),
};

/** Reads and parses one INI file from the VFS (the file name in diagnostics is its VFS path). */
export async function readIni(vfs: Vfs, path: string, syntax: IniSyntax = ZERO_HOUR_INI_SYNTAX): Promise<IniDocument | undefined> {
  const f = vfs.get(path);
  if (!f) return undefined;
  return parseIni(decodeIniText(await vfs.read(path)), f.path, syntax);
}

/**
 * The `INI::loadDirectory` order for `*.ini` under `dir` (a VFS prefix such as 'data/ini/object/'):
 * every file directly in the directory first, then every file in subdirectories; each group sorted by
 * lowercase path (the game's `compareNoCase`). VFS keys are already lowercase.
 */
export function iniDirectoryOrder(vfs: Vfs, dir: string): string[] {
  const prefix = dir.endsWith('/') ? dir : `${dir}/`;
  const keys = vfs.list(prefix).map((f) => f.key).filter((k) => k.endsWith('.ini'));
  const direct = keys.filter((k) => !k.slice(prefix.length).includes('/'));
  const nested = keys.filter((k) => k.slice(prefix.length).includes('/'));
  return [...direct, ...nested];
}

export async function readIniDirectory(vfs: Vfs, dir: string): Promise<IniDocument[]> {
  const docs: IniDocument[] = [];
  for (const key of iniDirectoryOrder(vfs, dir)) {
    const doc = await readIni(vfs, key);
    if (doc) docs.push(doc);
  }
  return docs;
}
