// Test helper: the sides of the stock game as the page derives them, from the faction rows of the stock ruleset (typed by hand; `hooks.real.test.ts` checks them against the real
// install) and the sides of `content/games/zh.json`. Importing this file configures nothing; call `useStockSides()` in a `beforeAll`.
import { readFileSync } from 'node:fs';
import { contentSetOf } from '../../src/content/contentSet';
import { sideTable } from '../../src/content/sides';
import type { FactionRow } from '../../src/content/sides';
import { configureSides } from '../../src/ui/skirmishChoice';

/** The 15 factions of the stock ruleset's `factions.json`: id, label, army (`baseSide`), playable. */
export const STOCK_FACTIONS: readonly FactionRow[] = [
  { id: 'zh.FactionAmerica', label: 'USA', baseSide: 'usa', playable: true },
  { id: 'zh.FactionAmericaAirForceGeneral', label: 'USA Air Force General', baseSide: 'usa', playable: true },
  { id: 'zh.FactionAmericaLaserGeneral', label: 'USA Laser General', baseSide: 'usa', playable: true },
  { id: 'zh.FactionAmericaSuperWeaponGeneral', label: 'USA Super Weapon General', baseSide: 'usa', playable: true },
  { id: 'zh.FactionBossGeneral', label: 'Boss General', baseSide: 'china', playable: true },
  { id: 'zh.FactionChina', label: 'China', baseSide: 'china', playable: true },
  { id: 'zh.FactionChinaInfantryGeneral', label: 'China Infantry General', baseSide: 'china', playable: true },
  { id: 'zh.FactionChinaNukeGeneral', label: 'China Nuke General', baseSide: 'china', playable: true },
  { id: 'zh.FactionChinaTankGeneral', label: 'China Tank General', baseSide: 'china', playable: true },
  { id: 'zh.FactionCivilian', label: 'Civilian', baseSide: 'civilian', playable: false },
  { id: 'zh.FactionGLA', label: 'GLA', baseSide: 'gla', playable: true },
  { id: 'zh.FactionGLADemolitionGeneral', label: 'GLA Demolition General', baseSide: 'gla', playable: true },
  { id: 'zh.FactionGLAStealthGeneral', label: 'GLA Stealth General', baseSide: 'gla', playable: true },
  { id: 'zh.FactionGLAToxinGeneral', label: 'GLA Toxin General', baseSide: 'gla', playable: true },
  { id: 'zh.FactionObserver', label: 'Observer', baseSide: 'observer', playable: false },
];

export const STOCK_MANIFEST: unknown = JSON.parse(readFileSync(new URL('../../../../content/games/zh.json', import.meta.url), 'utf8'));

/** The stock game's content set, read from the real manifest. */
export const stockContent = () => contentSetOf(STOCK_MANIFEST);

export function useStockSides(): void {
  configureSides(sideTable(stockContent().sides, STOCK_FACTIONS));
}
