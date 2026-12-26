// Which roster a match plays (decisions M6b-D5 and G-D7): the twelve-side roster by default (the GLA milestone), the eight-side m6b roster under `?roster=m6b`, the Milestone 6 core
// roster under `?roster=core`. A build that lacks a file falls back down the chain: all sides, then m6b, then core. Pure, so a test can drive it.
import type { Roster } from './sim/protocol';

export function chooseRoster(param: string | null, core: Roster | undefined, m6b: Roster | undefined, all?: Roster): Roster | undefined {
  if (param === 'core') return core;
  if (param === 'm6b') return m6b ?? core;
  return all ?? m6b ?? core;
}
