// The ORACLE for the equivalence tests: what Forge's `.big` export would write for the same edits, as INI text. It follows Forge's
// planner (packages/extractor/src/exportPlannerV2.ts): a value of an Object, Body or Behavior context replaces the key's line in that
// block; a value of a Weapon or Locomotor context goes into a copy of the shared block named `<name>_MOD_<Object>` (so the edit stays
// with that one unit), and the object's `Weapon = SLOT <name>` / `Locomotor = SET_X <names>` line is rewritten to point at the copy.
// The oracle shares no code with the bridge: it edits text, and the engine's own rules import then reads the result.
//
// One deliberate difference from Forge's CURRENT planner, matching the bridge: `mirror` (default true) copies EVERY locomotor named on
// the object's `Locomotor = SET_X A B` line, where Forge's planner edits the primary only (its mirror was reverted for a Zero Hour
// locomotor-table limit that the engine does not have). `mirror: false` reproduces Forge exactly.
import type { ForgeChange } from '../../src/forge';

const KEY: Record<string, string> = {
  buildCost: 'BuildCost', buildTime: 'BuildTime', visionRange: 'VisionRange', shroudClearingRange: 'ShroudClearingRange',
  transportSlotCount: 'TransportSlotCount', crushableLevel: 'CrushableLevel', maxHealth: 'MaxHealth', initialHealth: 'InitialHealth',
  primaryDamage: 'PrimaryDamage', primaryDamageRadius: 'PrimaryDamageRadius', attackRange: 'AttackRange', delayBetweenShots: 'DelayBetweenShots',
  clipSize: 'ClipSize', clipReloadTime: 'ClipReloadTime', weaponSpeed: 'WeaponSpeed', damageType: 'DamageType', experienceValue: 'ExperienceValue',
  experienceRequired: 'ExperienceRequired', maxSimultaneousOfType: 'MaxSimultaneousOfType',
  speed: 'Speed', speedDamaged: 'SpeedDamaged', turnRate: 'TurnRate', turnRateDamaged: 'TurnRateDamaged', acceleration: 'Acceleration',
  accelerationDamaged: 'AccelerationDamaged', braking: 'Braking', minTurnSpeed: 'MinTurnSpeed', stealthDelay: 'StealthDelay', detectionRange: 'DetectionRange',
};

const OPENER = /^\s*(WeaponSet|ArmorSet|LocomotorSet|Prerequisites)\s*$|^\s*(Body|Behavior|Draw|ClientUpdate)\s*=\s*\S+\s+\S+\s*$/;
const isEnd = (l: string): boolean => /^\s*End\s*$/i.test(l);

/** [first, last] line of the block whose header matches; `last` is its End. Searches `lines[from..to]`. */
function block(lines: string[], header: RegExp, from = 0, to = lines.length - 1): [number, number] {
  for (let i = from; i <= to; i++) {
    if (!header.test(lines[i]!)) continue;
    let depth = 1;
    for (let j = i + 1; j <= to; j++) {
      if (isEnd(lines[j]!)) { depth--; if (depth === 0) return [i, j]; } else if (OPENER.test(lines[j]!)) depth++;
    }
  }
  throw new Error(`oracle: no block ${header}`);
}

/** Replace `Key = ...` among the direct children of the block (depth 1), or add it before its End. Returns the new line count delta. */
function setKey(lines: string[], [start, end]: [number, number], key: string, value: string): void {
  let depth = 1;
  for (let i = start + 1; i < end; i++) {
    const l = lines[i]!;
    if (isEnd(l)) { depth--; continue; }
    if (OPENER.test(l)) { depth++; continue; }
    if (depth === 1 && new RegExp(`^\\s*${key}\\s*=`, 'i').test(l)) { lines[i] = `${l.slice(0, l.indexOf(l.trim()))}${key} = ${value}`; return; }
  }
  lines.splice(end, 0, `  ${key} = ${value}`);
}

export interface OracleOptions { mirror?: boolean }

/** The patched INI files (path in the archive to text) for these Forge changes. */
export function forgeBigFiles(files: Readonly<Record<string, string>>, changes: readonly ForgeChange[], options: OracleOptions = {}): Record<string, string> {
  const mirror = options.mirror ?? true;
  const OBJECT_FILE = 'Data\\INI\\Object\\Fixture.ini';
  return forgeBigFilesIn(files, changes, OBJECT_FILE, mirror);
}

/** As `forgeBigFiles`, with the file that holds the Object blocks named (the real data keeps them in many files). */
export function forgeBigFilesIn(files: Readonly<Record<string, string>>, changes: readonly ForgeChange[], objectFile: string | ((objectName: string) => string), mirror: boolean): Record<string, string> {
  const text = new Map(Object.entries(files).map(([p, t]) => [p, t.split('\n')]));
  const lines = (path: string): string[] => { const l = text.get(path); if (!l) throw new Error(`oracle: no file ${path}`); return l; };
  const fileOf = (o: string): string => (typeof objectFile === 'string' ? objectFile : objectFile(o));
  const WEAPON_FILE = 'Data\\INI\\Weapon.ini';
  const LOCO_FILE = 'Data\\INI\\Locomotor.ini';
  const cloned = new Set<string>();

  // the last change to an (object, attribute) wins, as in the Forge database
  const latest = new Map<string, ForgeChange>();
  for (const c of changes) latest.set(`${c.objectName}\u0000${c.attribute}`, c);

  const cloneBlock = (path: string, kind: 'Weapon' | 'Locomotor', from: string, to: string): [number, number] => {
    const l = lines(path);
    if (!cloned.has(`${kind}:${to}`)) {
      const [s, e] = block(l, new RegExp(`^\\s*${kind}\\s+${from}\\s*$`));
      const copy = l.slice(s, e + 1);
      copy[0] = `${kind} ${to}`;
      l.push('', ...copy);
      cloned.add(`${kind}:${to}`);
    }
    return block(l, new RegExp(`^\\s*${kind}\\s+${to}\\s*$`));
  };

  for (const c of latest.values()) {
    const ini = KEY[c.attribute];
    if (ini === undefined) continue;
    const objLines = lines(fileOf(c.objectName));
    const obj = block(objLines, new RegExp(`^\\s*Object\\s+${c.objectName}\\s*$`));
    const [kind, ...rest] = c.context.split(':');
    if (kind === 'object') { setKey(objLines, obj, ini, c.value); continue; }
    if (kind === 'body' || kind === 'behavior') {
      const [cls, tag] = rest as [string, string];
      const sub = block(objLines, new RegExp(`^\\s*${kind === 'body' ? 'Body' : 'Behavior'}\\s*=\\s*${cls}\\s+${tag}\\s*$`), obj[0], obj[1]);
      setKey(objLines, sub, ini, c.value);
      continue;
    }
    if (kind === 'weapon') {
      const [name, slot, cond] = rest as [string, string, string];
      const clone = `${name}_MOD_${c.objectName}`;
      const wb = cloneBlock(WEAPON_FILE, 'Weapon', name, clone);
      setKey(lines(WEAPON_FILE), wb, ini, c.value);
      const expr = cond.replace(/^Conditions=/, '');
      const wanted = expr === 'None' ? '' : expr.split(/\s+/).sort().join(' ');
      const o2 = block(objLines, new RegExp(`^\\s*Object\\s+${c.objectName}\\s*$`));
      for (let i = o2[0]; i <= o2[1]; i++) {
        if (!/^\s*WeaponSet\s*$/.test(objLines[i]!)) continue;
        const ws = block(objLines, /^\s*WeaponSet\s*$/, i, o2[1]);
        const condLine = objLines.slice(ws[0], ws[1]).find((l) => /^\s*Conditions\s*=/i.test(l));
        const have = (condLine?.split('=')[1] ?? 'None').trim();
        if ((have.toLowerCase() === 'none' ? '' : have.split(/\s+/).sort().join(' ')) !== wanted) continue;
        for (let j = ws[0]; j < ws[1]; j++) {
          const m = new RegExp(`^(\\s*Weapon\\s*=\\s*${slot}\\s+)${name}\\s*$`, 'i').exec(objLines[j]!);
          if (m) objLines[j] = `${m[1]}${clone}`;
        }
      }
      continue;
    }
    if (kind === 'locomotor') {
      const [name, set] = rest as [string, string];
      const o2 = block(objLines, new RegExp(`^\\s*Object\\s+${c.objectName}\\s*$`));
      // the names come from the ORIGINAL line: an earlier change may already have pointed it at clones
      const origLines = (files[fileOf(c.objectName)] ?? '').split('\n');
      const orig = block(origLines, new RegExp(`^\\s*Object\\s+${c.objectName}\\s*$`));
      const original = new RegExp(`^\\s*Locomotor\\s*=\\s*${set}\\s+(.+)$`, 'i');
      const originalNames = origLines.slice(orig[0], orig[1] + 1).map((l) => original.exec(l)?.[1]?.trim().split(/\s+/)).find((n) => n !== undefined) ?? [];
      for (let i = o2[0]; i <= o2[1]; i++) {
        const m = new RegExp(`^(\\s*Locomotor\\s*=\\s*${set}\\s+)(.+)$`, 'i').exec(objLines[i]!);
        if (!m) continue;
        const names = originalNames;
        const targets = mirror ? names : names.filter((n) => n === name);
        const swapped = names.map((n) => {
          if (!targets.includes(n)) return n;
          const clone = `${n}_MOD_${c.objectName}`;
          setKey(lines(LOCO_FILE), cloneBlock(LOCO_FILE, 'Locomotor', n, clone), ini, c.value);
          return clone;
        });
        objLines[i] = `${m[1]}${swapped.join(' ')}`;
      }
    }
  }
  return Object.fromEntries([...text].map(([p, l]) => [p, l.join('\n')]));
}

const DEPENDENT: Record<string, string> = { visionRange: 'shroudClearingRange', speed: 'speedDamaged', turnRate: 'turnRateDamaged', acceleration: 'accelerationDamaged' };

/**
 * What Forge's database would lack: the dependents (shroud range, damaged speed ...) whose key the INI block does not set, for every
 * change of a base attribute. Forge writes a `unit_attributes` row for a key only when the INI has it, so this reads the INI text.
 */
export function unsetAttributes(
  files: Readonly<Record<string, string>>,
  changes: readonly ForgeChange[],
  objectFile: string | ((objectName: string) => string) = 'Data\\INI\\Object\\Fixture.ini',
): { objectName: string; attribute: string }[] {
  const out: { objectName: string; attribute: string }[] = [];
  for (const c of changes) {
    const dependent = DEPENDENT[c.attribute];
    if (dependent === undefined) continue;
    const key = KEY[dependent]!;
    const [kind, name] = c.context.split(':');
    const path = kind === 'locomotor' ? 'Data\\INI\\Locomotor.ini' : typeof objectFile === 'string' ? objectFile : objectFile(c.objectName);
    const lines = (files[path] ?? '').split('\n');
    const [s, e] = kind === 'locomotor' ? block(lines, new RegExp(`^\\s*Locomotor\\s+${name}\\s*$`)) : block(lines, new RegExp(`^\\s*Object\\s+${c.objectName}\\s*$`));
    const has = lines.slice(s, e).some((l) => new RegExp(`^\\s*${key}\\s*=`, 'i').test(l));
    if (!has) out.push({ objectName: c.objectName, attribute: dependent });
  }
  return out;
}

/** The INI route's reading of the same rule: the game derives the unset dependent, so Forge's `.big` carries it along with the base edit. */
export function withDerived(changes: readonly ForgeChange[], unset: readonly { objectName: string; attribute: string }[]): ForgeChange[] {
  const out = [...changes];
  for (const c of changes) {
    const dependent = DEPENDENT[c.attribute];
    if (dependent !== undefined && unset.some((u) => u.objectName === c.objectName && u.attribute === dependent) && !changes.some((x) => x.objectName === c.objectName && x.attribute === dependent)) {
      out.push({ ...c, attribute: dependent });
    }
  }
  return out;
}
