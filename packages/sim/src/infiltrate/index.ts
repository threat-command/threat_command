// Owner: WP-C (stub from the GLA milestone phase 0). The infiltrate modules of the GLA infantry (docs/plans/milestone-gla.md section 5.7): `hijack.ts`, `carBomb.ts`, `sabotage.ts` export the
// factories; `slot.ts` (real since phase 0) builds the object's `slots.infiltrate` from the modules a unit carries; `contain/enterCollide.ts` (real) is the only caller of `execute`.
export type { InfiltrateModule } from './slot';
export { attachInfiltrate } from './slot';
export { carBombFactories } from './carBomb';
export { hijackFactories } from './hijack';
export { sabotageFactories } from './sabotage';
