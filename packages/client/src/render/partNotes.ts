// Owner: WP-B. The JSON `note` of a visual-states v1 part (docs/formats/visual-states-v1.md, "part notes"): what the importer carries beyond the schema. A special-draw part (laser, stream)
// holds its look; the first model part of a unit holds the chassis presentation of its locomotor and the laser looks of its weapons.
import { localName } from '../content/ids';
import type { VisualStatesV1 } from '@threat-command/packs';
import type { ChassisParams } from './procedural';

export interface LaserLook {
  texture: string | null;
  numBeams: number; innerWidth: number; outerWidth: number;
  innerColor: [number, number, number, number]; outerColor: [number, number, number, number];
  maxIntensityFrames: number; fadeFrames: number; scrollRate: number; tile: boolean;
  segments: number; arcHeight: number; segmentOverlapRatio: number; tilingScalar: number;
}
export interface StreamLook { texture: string | null; width: number; tileFactor: number; scrollRate: number; maxSegments: number }
export interface LocoLook extends ChassisParams { speed: number; wheelTurnAngle: number; hasSuspension: boolean }

export interface PartNote {
  v: 1;
  laser?: LaserLook;
  stream?: StreamLook;
  loco?: LocoLook;
  weaponLasers?: Record<string, LaserLook & { object: string }>;
  weaponStreams?: Record<string, StreamLook & { object: string }>;
}

export function readPartNote(note: string | undefined): PartNote | null {
  if (note === undefined || !note.startsWith('{')) return null;
  try {
    const n = JSON.parse(note) as PartNote;
    return n !== null && typeof n === 'object' && n.v === 1 ? n : null;
  } catch {
    return null;
  }
}

/** What a unit's document says beyond the schema, gathered from all its parts. */
export interface UnitNotes {
  loco: LocoLook | null;
  weaponLasers: ReadonlyMap<string, LaserLook & { object: string }>;
  weaponStreams: ReadonlyMap<string, StreamLook & { object: string }>;
  /** The special-draw look of a laser or stream object, by part key. */
  parts: ReadonlyMap<string, PartNote>;
}

export function unitNotes(doc: Pick<VisualStatesV1, 'parts'>): UnitNotes {
  let loco: LocoLook | null = null;
  const lasers = new Map<string, LaserLook & { object: string }>();
  const streams = new Map<string, StreamLook & { object: string }>();
  const parts = new Map<string, PartNote>();
  for (const p of doc.parts) {
    const n = readPartNote(p.note);
    if (n === null) continue;
    parts.set(p.key, n);
    if (n.loco !== undefined && loco === null) loco = n.loco;
    for (const [w, look] of Object.entries(n.weaponLasers ?? {})) lasers.set(w.toLowerCase(), look);
    for (const [w, look] of Object.entries(n.weaponStreams ?? {})) streams.set(w.toLowerCase(), look);
  }
  return { loco, weaponLasers: lasers, weaponStreams: streams, parts };
}

/** The laser a weapon id draws: `pk.PaladinPointDefenseLaser` or `PaladinPointDefenseLaser`, in any case. */
export function laserOfWeapon(notes: UnitNotes, weaponId: string): (LaserLook & { object: string }) | null {
  const key = weaponId.toLowerCase();
  return notes.weaponLasers.get(key) ?? notes.weaponLasers.get(localName(key)) ?? null;
}

export function streamOfWeapon(notes: UnitNotes, weaponId: string): (StreamLook & { object: string }) | null {
  const key = weaponId.toLowerCase();
  return notes.weaponStreams.get(key) ?? notes.weaponStreams.get(localName(key)) ?? null;
}
