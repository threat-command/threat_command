// Owner: WP-A (Milestone 6b). The superweapons: the Particle Uplink Cannon (`superweapon/particleUplink.ts`), the Neutron Missile and its launcher, blasts and shells
// (`superweapon/neutron.ts`). Engine types this file registers: `particleUplinkCannon`, `neutronMissile`, `slowDeath.neutronMissile`, `neutronBlast`, `missileLauncherBuilding`.
// Spec: docs/components/superweapons.md.

import type { ComponentFactory } from '../contracts';
import { neutronFactories } from './neutron';
import { particleUplinkCannonFactory } from './particleUplink';

export { particleUplinkOf } from './particleUplink';
export type { ParticleUplinkHandle, PuStatus } from './particleUplink';
export { blastDamage, missileLauncherOf, neutronDeathOf, neutronMissileOf } from './neutron';
export type { LauncherHandle, NeutronDeathHandle, NeutronMissileHandle } from './neutron';

export const superweaponFactories: readonly ComponentFactory[] = [particleUplinkCannonFactory, ...neutronFactories];
