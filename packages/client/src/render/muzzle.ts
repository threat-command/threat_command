// Owner: WP-B (Models in motion, shadows, special draws and road junctions). The weapon barrels of a model and its muzzle flashes: `ModelConditionInfo::validateWeaponBarrelInfo`
// (W3DModelDraw.cpp:716-856) and `handleWeaponFireFX` (:3696-3769). The real `WeaponMuzzleFlash` sub-objects (hidden at rest by the importer) are shown on `weaponFired` for as long as the
// barrel's recoil is in its start phase (`render/procedural.ts`: one draw for a barrel without a recoil bone), instead of a billboard; mutation B-3.
import type { FireBonesV1, RecoilV1 } from '@threat-command/packs';
import { fireRecoil, newRecoil, stepRecoil, flashVisible, FrameClock } from './procedural';
import type { RecoilState } from './procedural';

/** The bone names (as they exist in the model) of one barrel of one weapon slot; null where the barrel has none. */
export interface Barrel { fxBone: string | null; launchBone: string | null; flashBone: string | null; recoilBone: string | null }

const pad2 = (i: number): string => (i < 10 ? `0${i}` : String(i));

/** A case-insensitive lookup of the model's node names; `find('muzzle01')` gives the node's real name. */
export type NodeFinder = (name: string) => string | undefined;

export function finderOf(names: Iterable<string>): NodeFinder {
  const folded = new Map<string, string>();
  for (const n of names) if (!folded.has(n.toLowerCase())) folded.set(n.toLowerCase(), n);
  return (name) => folded.get(name.toLowerCase());
}

/**
 * The barrels of a weapon slot: for i = 1..99 the bones `<name>NN` of the four kinds (the fire FX bone falls back to the previous barrel's when only the flash is numbered), stopping at
 * the first i where none exists; with none found, the unadorned names. A model with no bone of the slot has no barrels.
 */
export function barrelsOf(find: NodeFinder, fb: Pick<FireBonesV1, 'fxBone' | 'launchBone' | 'muzzleFlash' | 'recoilBone'>): Barrel[] {
  const out: Barrel[] = [];
  if (fb.fxBone === null && fb.launchBone === null && fb.muzzleFlash === null && fb.recoilBone === null) return out;
  const pick = (base: string | null, i: number | null): string | null => (base === null ? null : (find(i === null ? base : `${base}${pad2(i)}`) ?? null));
  let prevFx: string | null = null;
  for (let i = 1; i <= 99; i++) {
    const recoilBone = pick(fb.recoilBone, i);
    const flashBone = pick(fb.muzzleFlash, i);
    let fxBone = pick(fb.fxBone, i);
    if (fxBone === null && flashBone !== null) fxBone = prevFx;
    const launchBone = pick(fb.launchBone, i);
    if (fxBone === null && recoilBone === null && flashBone === null && launchBone === null) break;
    out.push({ fxBone, launchBone, flashBone, recoilBone });
    prevFx = fxBone;
  }
  if (out.length === 0) {
    const b: Barrel = { recoilBone: pick(fb.recoilBone, null), flashBone: pick(fb.muzzleFlash, null), launchBone: pick(fb.launchBone, null), fxBone: pick(fb.fxBone, null) };
    if (b.fxBone !== null || b.recoilBone !== null || b.flashBone !== null || b.launchBone !== null) out.push(b);
  }
  return out;
}

/** The barrels of one slot with the recoil state of each. */
export class SlotFx {
  readonly recoils: RecoilState[];
  constructor(readonly barrels: readonly Barrel[], private readonly recoil: RecoilV1) {
    this.recoils = barrels.map(() => newRecoil());
  }

  /** A shot from barrel `index` (a barrel number past the end uses the first, as EA does). Starts its recoil and shows its flash. Returns the barrel used. */
  fire(index: number): number {
    const i = index < 0 || index >= this.barrels.length ? 0 : index;
    const b = this.barrels[i];
    if (b === undefined) return -1;
    if (b.recoilBone !== null || b.flashBone !== null) fireRecoil(this.recoils[i] as RecoilState, this.recoil);
    return i;
  }

  /** One logic frame for every barrel. */
  step(): void {
    this.barrels.forEach((b, i) => stepRecoil(this.recoils[i] as RecoilState, this.recoil, b.recoilBone !== null));
  }

  flashVisible(i: number): boolean {
    return this.barrels[i]?.flashBone != null && flashVisible(this.recoils[i] as RecoilState);
  }

  shift(i: number): number {
    return this.recoils[i]?.shift ?? 0;
  }
}

export { FrameClock };
