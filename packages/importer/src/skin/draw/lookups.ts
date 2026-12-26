// Owner: WP-B. The two INI lookups the draw readers need beyond a unit's own draw modules: its locomotor (the chassis presentation fields, decision D10) and, per weapon, the laser object
// the weapon draws (`LaserName`). Both files are parsed once per conversion session.
import type { IniBlock } from '@threat-command/formats';
import type { Vfs } from '@threat-command/formats';
import { readIni } from '../../ini/iniFiles';
import type { ObjectIndex, ThingSource } from '../../ini/objects';
import { LOGIC_FRAMES_PER_SECOND, fieldsOfBlock, real, boolean } from './fields';
import type { Fields } from './fields';
import { laserLook, streamLook } from './special';
import type { LaserLookData, StreamLookData } from './special';

/** The chassis presentation of a locomotor, in EA's internal units (angles in radians, the bounce kick per logic frame, the speed per second). */
export interface LocoLookData {
  speed: number;
  accelPitchLimit: number; decelPitchLimit: number; bounceKick: number;
  pitchStiffness: number; rollStiffness: number; pitchDamping: number; rollDamping: number;
  forwardAccelCoef: number; lateralAccelCoef: number; uniformAxialDamping: number;
  wheelTurnAngle: number; hasSuspension: boolean;
}

const RAD = Math.PI / 180;

export function locoLook(f: Fields): LocoLookData {
  return {
    speed: real(f, 'Speed', 0),
    accelPitchLimit: real(f, 'AccelerationPitchLimit', 0) * RAD, decelPitchLimit: real(f, 'DecelerationPitchLimit', 0) * RAD,
    bounceKick: (real(f, 'BounceAmount', 0) * RAD) / LOGIC_FRAMES_PER_SECOND,
    pitchStiffness: real(f, 'PitchStiffness', 0.1), rollStiffness: real(f, 'RollStiffness', 0.1),
    pitchDamping: real(f, 'PitchDamping', 0.9), rollDamping: real(f, 'RollDamping', 0.9),
    forwardAccelCoef: real(f, 'ForwardAccelerationPitchFactor', 0), lateralAccelCoef: real(f, 'LateralAccelerationRollFactor', 0),
    uniformAxialDamping: real(f, 'UniformAxialDamping', 1),
    wheelTurnAngle: real(f, 'FrontWheelTurnAngle', 0) * RAD, hasSuspension: boolean(f, 'HasSuspension', false),
  };
}

export interface DrawLookups {
  /** The locomotor a name refers to, or null. */
  locomotor(name: string): LocoLookData | null;
  /** The `LaserName` of a weapon, or null. */
  laserOfWeapon(weapon: string): string | null;
  /** The `ProjectileStreamName` of a weapon, or null. */
  streamOfWeapon(weapon: string): string | null;
}

async function blocksOf(vfs: Vfs, path: string, type: string): Promise<Map<string, IniBlock>> {
  const out = new Map<string, IniBlock>();
  const doc = await readIni(vfs, path);
  if (doc === undefined) return out;
  for (const b of doc.blocks) if (b.type.toLowerCase() === type && b.args[0] !== undefined) out.set(b.args[0].toLowerCase(), b);
  return out;
}

const cache = new WeakMap<Vfs, Promise<DrawLookups>>();

export function drawLookups(vfs: Vfs): Promise<DrawLookups> {
  let p = cache.get(vfs);
  if (p === undefined) {
    p = (async () => {
      const [locos, weapons] = await Promise.all([blocksOf(vfs, 'data/ini/locomotor.ini', 'locomotor'), blocksOf(vfs, 'data/ini/weapon.ini', 'weapon')]);
      const locoCache = new Map<string, LocoLookData | null>();
      return {
        locomotor(name: string): LocoLookData | null {
          const key = name.toLowerCase();
          if (!locoCache.has(key)) { const b = locos.get(key); locoCache.set(key, b === undefined ? null : locoLook(fieldsOfBlock(b))); }
          return locoCache.get(key) ?? null;
        },
        laserOfWeapon(weapon: string): string | null {
          const b = weapons.get(weapon.toLowerCase());
          if (b === undefined) return null;
          const v = fieldsOfBlock(b).get('lasername');
          return v === undefined || v.trim() === '' || v.trim().toLowerCase() === 'none' ? null : v.trim();
        },
        streamOfWeapon(weapon: string): string | null {
          const b = weapons.get(weapon.toLowerCase());
          if (b === undefined) return null;
          const v = fieldsOfBlock(b).get('projectilestreamname');
          return v === undefined || v.trim() === '' || v.trim().toLowerCase() === 'none' ? null : v.trim();
        },
      };
    })();
    cache.set(vfs, p);
  }
  return p;
}

/** The normal locomotor name of an object: `Locomotor = SET_NORMAL <name>` in its AI update module (a reskin that declares none keeps its parent's), or null. */
export function normalLocomotorName(objects: ObjectIndex, thing: ThingSource, seen = new Set<ThingSource>()): string | null {
  if (seen.has(thing)) return null;
  seen.add(thing);
  const scan = (b: IniBlock): string | null => {
    for (const e of b.entries) {
      if (e.kind === 'field') {
        if (e.key.toLowerCase() === 'locomotor' && (e.values[0] ?? '').toUpperCase() === 'SET_NORMAL' && e.values[1] !== undefined) return e.values[1];
      } else {
        const r = scan(e);
        if (r !== null) return r;
      }
    }
    return null;
  };
  const own = scan(thing.block);
  if (own !== null) return own;
  const parent = thing.isReskin && thing.parent !== undefined ? objects.get(thing.parent) : undefined;
  return parent === undefined ? null : normalLocomotorName(objects, parent, seen);
}

/** The weapon names of an object's weapon sets (`WeaponSet` blocks with `Weapon = SLOT Name`), unique, in file order. */
export function weaponNamesOf(objects: ObjectIndex, thing: ThingSource, seen = new Set<ThingSource>()): string[] {
  if (seen.has(thing)) return [];
  seen.add(thing);
  const names: string[] = [];
  for (const e of thing.block.entries) {
    if (e.kind !== 'block' || e.type.toLowerCase() !== 'weaponset') continue;
    for (const w of e.entries) if (w.kind === 'field' && w.key.toLowerCase() === 'weapon' && w.values[1] !== undefined && !names.includes(w.values[1])) names.push(w.values[1]);
  }
  if (names.length > 0) return names;
  const parent = thing.isReskin && thing.parent !== undefined ? objects.get(thing.parent) : objects.defaultThing;
  return parent === undefined ? [] : weaponNamesOf(objects, parent, seen);
}

/** The laser look of a laser object (the first `W3DLaserDraw` it has), or null. */
export function laserLookOfObject(objects: ObjectIndex, name: string): LaserLookData | null {
  const t = objects.get(name);
  if (t === undefined) return null;
  for (const b of objects.drawBlocks(t)) if ((b.args[0] ?? '').toLowerCase() === 'w3dlaserdraw') return laserLook(fieldsOfBlock(b));
  return null;
}

/** The stream look of a stream object (the first `W3DProjectileStreamDraw` it has), or null. */
export function streamLookOfObject(objects: ObjectIndex, name: string): StreamLookData | null {
  const t = objects.get(name);
  if (t === undefined) return null;
  for (const b of objects.drawBlocks(t)) if ((b.args[0] ?? '').toLowerCase() === 'w3dprojectilestreamdraw') return streamLook(fieldsOfBlock(b));
  return null;
}
