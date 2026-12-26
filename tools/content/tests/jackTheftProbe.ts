// The mission's side of the theft switch for the Marrowdyke witness (packages/sim/scenarios/probe-only/jack-theft-marrowdyke.json): a mission sets `setOverrideTheft` at its start,
// before the first press. The scenario CLI has no field for it, so the witness sets it from a probe at tick 1 (`--probe`), which runs before any command.
import { setOverrideTheft } from '../../../packages/sim/src';
import type { World } from '../../../packages/sim/src';

export default function probe(tick: number, world: World): void {
  if (tick === 1) setOverrideTheft(world, { power: 'u2050.Ability_JackJackOverride', kinds: ['vehicle'] });
}
