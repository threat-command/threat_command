// 2050 Null Directive power ledger (docs/plans/2050-generals-null-build.md section 1.2, slice N1). Power is whole numbers, and a factor applied to each unit's draw would round every unit alone
// (a Ripper's 1 becomes 1 or 0) and could not be taken back exactly. So a player who owns an upgrade naming `upkeep`, `upkeep.small`, `upkeep.large` or `power.output` keeps the RAW unit draws
// (by size class) and the RAW plant output in `PlayerState.nullGrid`, and the demand and supply hold the one rounded total made from them. Everyone else has no ledger and runs the plain path.

import type { NullGridLedger, PlayerIndex, ReadonlyWorldView } from '../contracts';
import { playerFactorNamed } from './factors';

const f = Math.fround;
type Source = Pick<ReadonlyWorldView, 'players' | 'content'>;

/** The factors that make a player's power ledger exist. */
export const LEDGER_FACTORS: readonly string[] = ['upkeep', 'upkeep.small', 'upkeep.large', 'power.output'];

/** Whether any owned upgrade of the player names a ledger factor. */
export function namesLedgerFactor(world: Source, player: PlayerIndex): boolean {
  return LEDGER_FACTORS.some((name) => playerFactorNamed(world, player, name) !== undefined);
}

/** The draw and output the raw sums come to under the player's factors: each product is float32, and each sum is rounded once. */
export function ledgerTotals(world: Source, player: PlayerIndex, g: NullGridLedger): { draw: number; output: number } {
  const all = f(playerFactorNamed(world, player, 'upkeep') ?? 1);
  const small = f(playerFactorNamed(world, player, 'upkeep.small') ?? 1);
  const large = f(playerFactorNamed(world, player, 'upkeep.large') ?? 1);
  const out = f(playerFactorNamed(world, player, 'power.output') ?? 1);
  const draw = f(f(f(g.rawSmall * all) * small) + f(f(g.rawLarge * all) * large)) + f(g.rawOther * all);
  return { draw: Math.round(f(draw)), output: Math.round(f(g.rawPlant * out)) };
}
