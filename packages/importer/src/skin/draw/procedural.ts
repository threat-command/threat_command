// Owner: WP-B (Models in motion, shadows, special draws and road junctions). The procedural motion of a draw module (W3DTankDraw, W3DTruckDraw, W3DTankTruckDraw, the W3DOverlord*
// variants, W3DSupplyDraw, W3DPoliceCarDraw) as `procedural` of a v1 part, and `InitialRecoilSpeed` and friends as `recoil` (docs/formats/visual-states-v1.md).
//
// Units are EA's own, per LOGIC FRAME (30 a second): `parseVelocityReal` divides the INI's per-second value by 30, and so does this. Tread rates are texture widths per frame; recoil speeds
// are world units per frame; the runtime scales by the elapsed frames (`render/procedural.ts`).
import type { ProceduralV1, RecoilV1, TireRoleV1 } from '@threat-command/packs';
import { LOGIC_FRAMES_PER_SECOND, real, text } from './fields';
import type { Fields } from './fields';

type TankMotion = Extract<ProceduralV1, { kind: 'tank' }>;
type TruckMotion = Extract<ProceduralV1, { kind: 'truck' }>;

/** The INI keys of the tire bones, by role (W3DTruckDraw.cpp, W3DTankTruckDraw.cpp). */
export const TIRE_KEYS: readonly (readonly [TireRoleV1, string])[] = [
  ['frontLeft', 'leftfronttirebone'], ['frontRight', 'rightfronttirebone'], ['rearLeft', 'leftreartirebone'], ['rearRight', 'rightreartirebone'],
  ['midFrontLeft', 'midleftfronttirebone'], ['midFrontRight', 'midrightfronttirebone'], ['midRearLeft', 'midleftreartirebone'], ['midRearRight', 'midrightreartirebone'],
  ['midMidLeft', 'midleftmidtirebone'], ['midMidRight', 'midrightmidtirebone'],
];

function tank(f: Fields): Omit<TankMotion, 'kind' | 'overlord'> {
  return {
    treadRate: real(f, 'TreadAnimationRate', 0) / LOGIC_FRAMES_PER_SECOND,
    treadDriveFraction: real(f, 'TreadDriveSpeedFraction', 0.3),
    treadPivotFraction: real(f, 'TreadPivotSpeedFraction', 0.6),
    treadDebrisLeft: text(f, 'TreadDebrisLeft') ?? 'TrackDebrisDirtLeft',
    treadDebrisRight: text(f, 'TreadDebrisRight') ?? 'TrackDebrisDirtRight',
  };
}

function truck(f: Fields): Omit<TruckMotion, 'kind' | 'overlord'> {
  const tires: { bone: string; role: TireRoleV1 }[] = [];
  for (const [role, key] of TIRE_KEYS) {
    const bone = text(f, key);
    if (bone !== null) tires.push({ bone: bone.toLowerCase(), role });
  }
  const cab = text(f, 'CabBone');
  const trailer = text(f, 'TrailerBone');
  return {
    tires,
    rotationMultiplier: real(f, 'TireRotationMultiplier', 0),
    powerslideRotationAddition: real(f, 'PowerslideRotationAddition', 0),
    rotationDamping: real(f, 'RotationDamping', 0.2),
    dust: text(f, 'Dust'), dirtSpray: text(f, 'DirtSpray'), powerslide: text(f, 'PowerslideSpray'),
    cab: cab === null ? null : { bone: cab.toLowerCase(), factor: real(f, 'CabRotationMultiplier', 0) },
    trailer: trailer === null ? null : { bone: trailer.toLowerCase(), factor: real(f, 'TrailerRotationMultiplier', 0) },
  };
}

/** `fields` are the draw module's INI fields by lowercase name. A module with no procedural motion gives null. */
export function buildProcedural(drawModule: string, fields: Fields): ProceduralV1 | null {
  switch (drawModule.toLowerCase()) {
    case 'w3dtankdraw': return { kind: 'tank', overlord: false, ...tank(fields) };
    case 'w3doverlordtankdraw': return { kind: 'tank', overlord: true, ...tank(fields) };
    case 'w3dtruckdraw': return { kind: 'truck', overlord: false, ...truck(fields) };
    case 'w3doverlordtruckdraw': return { kind: 'truck', overlord: true, ...truck(fields) };
    case 'w3dtanktruckdraw': return { kind: 'tankTruck', overlord: false, tank: tank(fields), truck: truck(fields) };
    case 'w3dsupplydraw': return { kind: 'supply', bonePrefix: text(fields, 'SupplyBonePrefix') ?? 'SUPPLYBONE' };
    case 'w3dpolicecardraw': return { kind: 'policeCar' };
    default: return null;
  }
}

/** The recoil constants of a model draw (`W3DModelDrawModuleData` constructor defaults when the INI says nothing); the caller gives them only to modules that have recoil bones. */
export function buildRecoil(fields: Fields): RecoilV1 | null {
  return {
    initialSpeed: fields.has('initialrecoilspeed') ? real(fields, 'InitialRecoilSpeed', 2) / LOGIC_FRAMES_PER_SECOND : 2,
    maxDistance: real(fields, 'MaxRecoilDistance', 3),
    damping: real(fields, 'RecoilDamping', 0.4),
    settleSpeed: fields.has('recoilsettlespeed') ? real(fields, 'RecoilSettleSpeed', 0.065 * LOGIC_FRAMES_PER_SECOND) / LOGIC_FRAMES_PER_SECOND : 0.065,
  };
}
