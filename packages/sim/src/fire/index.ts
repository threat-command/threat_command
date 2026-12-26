// Owner: WP-C (Milestone 6). `flammable` (aflame, burned), `fireWeapon.periodic` (fire / poison / radiation fields) and `death.fireWeapon`.
// Specs: docs/components/flammable.md, fire-field.md, death-fire-weapon.md. Registered by `parts/m6c.ts`.

import type { ComponentFactory } from '../contracts';
import { deathFireWeaponFactory } from './deathWeapon';
import { flammableFactory } from './flammable';
import { fireWeaponPeriodicFactory } from './periodic';

export { FLAME_DAMAGE_TYPES } from './flammable';
export const fireFactories: readonly ComponentFactory[] = [flammableFactory, fireWeaponPeriodicFactory, deathFireWeaponFactory];
