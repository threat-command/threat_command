// Players and the relationship matrix (plan 5.8). Player 0 is the neutral player and always exists.

import type { PlayerState, Relationship, SimConfig } from '../contracts';
import { createPlayerTunnels } from '../player/tunnels';
import { rankTableOf } from '../player/ranks';

export function buildPlayers(config: SimConfig): { players: PlayerState[]; relations: Relationship[][] } {
  const setups = [...config.players];
  if (!setups.some((p) => p.index === 0)) setups.push({ index: 0, faction: '', color: 0 });
  setups.sort((a, b) => a.index - b.index);
  const players: PlayerState[] = setups.map((p, i) => {
    if (p.index !== i) throw new Error(`player indexes must be unique and contiguous from 0 (got ${p.index} at position ${i})`);
    const table = rankTableOf(config.content, p.faction);
    const rank = Math.max(1, Math.min(table.length, p.rank ?? 1));
    return {
      index: p.index,
      faction: p.faction,
      color: p.color,
      type: p.type ?? 'human',
      money: p.money ?? 0,
      energyProduction: 0,
      energyConsumption: 0,
      brownOut: false,
      radarCount: 0,
      radarDisableProofCount: 0,
      radarDisabled: false,
      upgrades: new Set<string>(p.upgrades ?? []),
      upgradesInProduction: new Set<string>(),
      // EA `Player::resetSciences` (Player.cpp): a new player starts with its PlayerTemplate `IntrinsicSciences` (`SCIENCE_AMERICA`, the
      // prerequisite of nearly every science); the setup's own list is added on top (scenarios, saved games).
      sciences: new Set<string>([...(config.content.factions.get(p.faction)?.intrinsicSciences ?? []), ...(p.sciences ?? [])]),
      rankLevel: rank,
      skillPoints: table[rank - 1]?.skillPointsNeeded ?? 0,
      sciencePurchasePoints: 0,
      skillPointsModifier: 1,
      kills: 0,
      losses: 0,
      difficulty: p.difficulty ?? null,
      assist: p.assist === undefined ? null : { ...p.assist, ...(p.assist.versus === undefined ? {} : { versus: p.assist.versus.map((r) => ({ ...r })) }) },
      powerSabotagedUntil: 0,
      tunnels: createPlayerTunnels(p.index),
    };
  });
  const relations: Relationship[][] = players.map((_, a) => players.map((_, b): Relationship => (a === b ? 'allies' : 'neutral')));
  for (const p of setups) {
    for (const r of p.relations ?? []) {
      if (r.with < 0 || r.with >= players.length) throw new Error(`player ${p.index} relates to unknown player ${r.with}`);
      (relations[p.index] as Relationship[])[r.with] = r.relation;
      (relations[r.with] as Relationship[])[p.index] = r.relation;
    }
  }
  return { players, relations };
}
