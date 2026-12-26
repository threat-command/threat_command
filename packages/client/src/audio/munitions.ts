// The munitions in flight and what they leave (docs/plans/2050-projectiles.md sections 4.1 and 4.2; docs/audio-handoff.md "Step 3"). Pure.
//
// Three things the sound side needs that the sim does not say yet:
//   - which kind of projectile a detonating weapon fired. `weaponDetonated` names the weapon, not the projectile; `IMPACT_KIND` says it (missile, shell or heavy ballistic).
//     When the sim names the projectile's kind on the event, this table goes.
//   - the two munition events the sim has no union member for yet (`projectileIntercepted`, `projectileJammed`): `asMunitionEvent` reads them by shape, as `hacking.ts`
//     reads `hackEnded`, so the cue and its lookup exist now and sound the moment the sim emits them.
import type { SimEvent } from '@threat-command/sim';
import type { AudioCue } from './cues';

export const FORWARD_RELAY_BEAM = 'u2050.Weapon_ForwardRelayBeam';

/** A visible, credited interception, not an inference from a disappearing missile or just a beam shot. */
export function interceptionCues(events: readonly SimEvent[], visibleMunitionAt: (id: number) => AudioCue['at']): AudioCue[] {
  if (!events.some((e) => e.type === 'weaponFired' && e.weapon === FORWARD_RELAY_BEAM)) return [];
  const key = (tick: number, shooter: number, missile: number): string => `${tick}:${shooter}:${missile}`;
  const shots = new Set<string>();
  for (const e of events) {
    if (e.type === 'weaponFired' && e.weapon === FORWARD_RELAY_BEAM && e.target.kind === 'object') shots.add(key(e.tick, e.source, e.target.id));
  }
  const cues: AudioCue[] = [];
  for (const e of events) {
    if (e.type !== 'objectDied' || e.killer === null || !shots.delete(key(e.tick, e.killer, e.victim))) continue;
    const at = visibleMunitionAt(e.victim);
    if (at !== undefined) cues.push({ name: 'munition.shotDown', at, priority: 3 });
  }
  return cues;
}

export type ImpactKind = 'missile' | 'shell' | 'ballistic';

/** The flying weapons of the 2050 game by the kind of their impact. Keys are the ruleset weapon ids without their pack prefix. */
const IMPACT: Readonly<Record<string, ImpactKind>> = {
  // guided missiles and unguided rockets: a warhead's blast
  Weapon_AaMissile: 'missile', Weapon_PacketRocket: 'missile', Weapon_DartSpikeMissile: 'missile', Weapon_DroneMissile: 'missile',
  Weapon_InterceptorBanks: 'missile', Weapon_CapacitorMissile: 'missile', Weapon_ShrikeMissile: 'missile', Weapon_TalonMissile: 'missile', Weapon_LancerPaintTarget: 'missile',
  Weapon_SmartMissile: 'missile', Weapon_ShadeStrike: 'missile', Weapon_ShadeDive: 'missile', Weapon_NestRockets: 'missile', Weapon_MandateRockets: 'missile',
  Weapon_PrintedRocket: 'missile', Weapon_ShapedCharge: 'missile', Weapon_Launcher: 'missile', Weapon_RattlerRocket: 'missile',
  Weapon_RocketSalvo: 'missile', Weapon_SkitterAmmo: 'missile', Weapon_MantisRocketPods: 'missile', Weapon_GunshipRocket: 'missile',
  Weapon_ThermitePods: 'missile',
  // the Longbow and the Sling: heavy ballistic missiles
  Weapon_MissileArtillery: 'ballistic', Weapon_SlingMissile: 'ballistic', Weapon_SlingBunkerBuster: 'ballistic',
  // artillery shells: a shell landing on the ground
  Weapon_Artillery: 'shell', Weapon_HeavyArtillery: 'shell', Weapon_PyrePurgeShells: 'shell', Weapon_TapCannon: 'shell',
};

/** The impact kind of a weapon that flies, or null for a weapon that stays instant or is not 2050's. `u2050.Weapon_X` and `Weapon_X` are one key. */
export function impactKindOf(weapon: string): ImpactKind | null {
  return IMPACT[weapon.replace(/^[a-z][a-z0-9]*\./, '')] ?? null;
}

/** `projectileIntercepted`: a point-defence module shot a munition down. Not in the sim's union yet; `projectile` is the munition, `pos` where it was. */
export interface MunitionShotDown { type: 'projectileIntercepted'; tick: number; projectile: number; by?: number | null; pos?: { x: number; y: number } }
/** `projectileJammed`: a munition was lost to jamming (a subdued projectile is killed, body.ts). Not in the sim's union yet. */
export interface MunitionJammed { type: 'projectileJammed'; tick: number; projectile: number; by?: number | null; pos?: { x: number; y: number } }
export type MunitionEvent = MunitionShotDown | MunitionJammed;

/** The munition event of a sim event, read by shape (the sim's union does not carry these yet), or null for any other event. */
export function asMunitionEvent(e: SimEvent): MunitionEvent | null {
  const type = (e as unknown as { type?: unknown }).type;
  return type === 'projectileIntercepted' || type === 'projectileJammed' ? (e as unknown as MunitionEvent) : null;
}
