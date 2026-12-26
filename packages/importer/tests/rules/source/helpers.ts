// Fixtures for the rules-source tests: an in-memory INI tree behind the Vfs interface, a small synthetic
// module map, and lookups into the loaded RulesSource. No Zero Hour data anywhere.
import { VfsNotFoundError, normalizeVfsPath } from '@threat-command/formats';
import type { Vfs, VfsFile } from '@threat-command/formats';
import { loadRulesSource } from '../../../src/rules/source/loadRulesSource';
import type { EntryKind, ModuleInterface, ModuleLookup, ModuleMapRow, ResolvedEntry, ResolvedModule, RulesSource } from '../../../src/rules/contracts';

const encoder = new TextEncoder();

/** `files` maps a path below `data/ini/` ('object/units.ini', 'weapon.ini') to INI text. */
export function iniVfs(files: Readonly<Record<string, string>>): Vfs {
  const slots = new Map<string, { file: VfsFile; bytes: Uint8Array }>();
  for (const [name, text] of Object.entries(files)) {
    const path = `Data\\INI\\${name.replace(/\//g, '\\')}`;
    const bytes = encoder.encode(text);
    slots.set(normalizeVfsPath(path), { file: { key: normalizeVfsPath(path), path, archive: 'test.big', size: bytes.length }, bytes });
  }
  const keys = [...slots.keys()].sort();
  return {
    archives: ['test.big'],
    get: (p) => slots.get(normalizeVfsPath(p))?.file,
    async read(p) {
      const s = slots.get(normalizeVfsPath(p));
      if (!s) throw new VfsNotFoundError(p);
      return s.bytes;
    },
    list: (prefix) => keys.filter((k) => k.startsWith(normalizeVfsPath(prefix))).map((k) => slots.get(k)!.file),
    shadowedBy: () => [],
  };
}

const row = (zh: string, interfaces: ModuleInterface[], extra: Partial<ModuleMapRow> = {}): ModuleMapRow => ({
  zh, slot: interfaces.includes('draw') ? 'draw' : 'behavior', interfaces, isAi: false, type: 'x', domain: 'rules',
  status: 'unported', effort: 'S', eaLoc: 0, source: '', cards: [], ...extra,
});

/**
 * The synthetic module map. Interface masks are chosen so every clearing rule has a module that overlaps and
 * one that does not: DestroyDie (die), AutoHeal and Stealth and Flammable (update), Slow (update+die).
 */
export const ROWS: readonly ModuleMapRow[] = [
  row('InactiveBody', ['body'], { slot: 'body' }),
  row('ActiveBody', ['body'], { slot: 'body' }),
  row('DestroyDie', ['die', 'destroy']),
  row('SlowDeathBehavior', ['update', 'die']),
  row('FlammableUpdate', ['update']),
  row('AutoHealBehavior', ['update']),
  row('StealthUpdate', ['update']),
  row('CreateAtBirth', ['create']),
  row('AIUpdateInterface', ['update'], { isAi: true }),
  row('JetAIUpdate', ['update'], { isAi: true }),
  row('W3DDefaultDraw', ['draw'], { domain: 'skin' }),
  row('W3DModelDraw', ['draw'], { domain: 'skin' }),
];
const BY_NAME = new Map(ROWS.map((r) => [r.zh, r]));
export const lookup: ModuleLookup = (zh) => BY_NAME.get(zh);

/** A DefaultThingTemplate shaped like the stock one (plan section 3.2 point 4), with the same tags. */
export const DEFAULT_OBJECT = `
Object DefaultThingTemplate
  BuildCost = 0
  BuildTime = 1
  Side = Civilian
  KindOf = NONE
  Geometry = SPHERE
  WeaponSet
    Conditions = None
    Weapon = PRIMARY None
  End
  ArmorSet
    Conditions = None
    Armor = NoArmor
    DamageFX = None
  End
  UnitSpecificSounds
    WeaponUpgradeSound = NoSound
  End
  Body = InactiveBody ModuleTag_DefaultInactiveBody
  End
  Behavior = DestroyDie ModuleTag_DefaultDestroyDie
  End
  Draw = W3DDefaultDraw ModuleTag_DefaultW3DDefaultDraw
  End
  InheritableModule
    Behavior = AutoHealBehavior ModuleTag_DefaultAutoHealBehavior
      HealingAmount = 10
    End
  End
  OverrideableByLikeKind
    Behavior = StealthUpdate ModuleTag_DefaultStealthUpdate
      StealthDelay = 2000
    End
  End
End
`;

export async function load(files: Readonly<Record<string, string>>, modules: ModuleLookup = lookup): Promise<RulesSource> {
  return loadRulesSource(iniVfs(files), modules);
}

/** Loads `default/object.ini` plus the given object text. */
export async function loadObjects(objects: string, extra: Readonly<Record<string, string>> = {}): Promise<RulesSource> {
  return load({ 'default/object.ini': DEFAULT_OBJECT, 'object/test.ini': objects, ...extra });
}

export function entryOf(src: RulesSource, kind: EntryKind, name: string): ResolvedEntry {
  const e = src.entries.find((x) => x.kind === kind && x.name === name);
  if (!e) throw new Error(`no ${kind} ${name} in [${src.entries.map((x) => `${x.kind}:${x.name}`).join(', ')}]`);
  return e;
}

export const moduleTypes = (e: ResolvedEntry): string[] => e.modules.map((m) => m.zh);
export const moduleTags = (e: ResolvedEntry): string[] => e.modules.map((m) => m.tag);
export const fieldValues = (e: ResolvedEntry, key: string): string[][] =>
  e.fields.filter((f) => f.node.key.toLowerCase() === key.toLowerCase()).map((f) => [...f.node.values]);
export const errorCodes = (src: RulesSource): string[] => src.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
export const codes = (src: RulesSource): string[] => src.diagnostics.filter((d) => d.severity !== 'info').map((d) => d.code);
export type { ResolvedModule };

/** 1-based line of the `nth` line of `text` containing `needle`. */
export function lineOf(text: string, needle: string, nth = 0): number {
  const hits = text.split('\n').flatMap((l, i) => (l.includes(needle) ? [i + 1] : []));
  const n = hits[nth];
  if (n === undefined) throw new Error(`no line ${nth} containing "${needle}"`);
  return n;
}

/** True when the source lists line `line` of the VFS file `file` (path below data/ini, any case) as superseded. */
export function isSuperseded(src: RulesSource, file: string, line: number): boolean {
  const want = normalizeVfsPath(`Data\\INI\\${file}`);
  return src.superseded.some((r) => normalizeVfsPath(r.file) === want && r.line === line);
}
