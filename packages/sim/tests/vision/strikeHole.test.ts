// D6 (docs/plans/base-shield-strike-hole.md): the base shield clears where a 2050 superweapon strikes, on the committed 2050 ruleset. Expected values are written out by hand from the rules, not read from the code:
//   the shield is 400 round the Command Hub at (1500, 1500) (10 cells of 40), the strike is at (1500, 1300), cell (37, 32); a strike's hole is its radius times 1.25 (`strikeHoleScale`), rounded up to whole cells;
//   Nanite Cloud: radius 225, 281.25 = 8 cells (7.03 rounded up), lives 600 ticks; Contagion: radius 120, 150 = 4 cells, the seed lives 360 ticks after it infects (12 hits of 1 s) and dies on the tick after;
//   Deep Bore: reach 50, 62.5 = 2 cells, a run along y = 1300 from x = 1300 to 1700 takes the 90-tick drill and 400 / 2 = 200 ticks of travel, the trail is gone 290 ticks after the press (the tick that ends it is the 291st).
// The hole stays 150 ticks (5 s, `unlookPersistDurationMs`) after the strike is over. Owner and ally see through it; a third player, an enemy of the shield's owner, keeps its cover.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const OWNER = 1; // the striker (Kiln: it owns the Fusion Silo)
const ALLY = 2;
const VICTIM = 3; // the shield's owner
const THIRD = 4; // at war with everyone, the victim included
const BORE = 'u2050.Power_DeepBore';
const players: PlayerSetup[] = [
  { index: OWNER, faction: 'u2050.FactionKiln', color: 1, money: 100000, relations: [{ with: ALLY, relation: 'allies' }, { with: VICTIM, relation: 'enemies' }, { with: THIRD, relation: 'enemies' }] },
  { index: ALLY, faction: 'u2050.FactionArgent', color: 2, money: 100000, relations: [{ with: VICTIM, relation: 'enemies' }, { with: THIRD, relation: 'enemies' }] },
  { index: VICTIM, faction: 'u2050.FactionArgent', color: 3, money: 100000, relations: [{ with: THIRD, relation: 'enemies' }] },
  { index: THIRD, faction: 'u2050.FactionFray', color: 4, money: 100000 },
];
const instantReload = (files: RulesFiles): void => {
  (files.specialPowers!.entries as { id: string; reloadMs: number }[]).find((p) => p.id === BORE)!.reloadMs = 0;
};
const visionOf = (files: RulesFiles): Record<string, unknown> => (files['gameData']!.entries as { vision: Record<string, unknown> }[])[0]!.vision;

/** The victim's hub with Base Stealth on, the others' anchors far away (a player with nothing left is out of the game), and the owner's silo and furnace for the bore. */
function scene(edit?: (files: RulesFiles) => void): { g: U2050World; silo: SimObject; hub: SimObject } {
  const g = u2050World(1, (files) => { instantReload(files); edit?.(files); }, 300, undefined, players);
  const hub = g.make('u2050.CommandHub', VICTIM, 1500, 1500);
  g.world.enqueue({ type: 'debug.setUpgrade', player: VICTIM, objects: [hub.id], upgrade: 'u2050.Upgrade_BaseStealth', on: true });
  const silo = g.make('u2050.FusionSilo', OWNER, 100, 100);
  g.make('u2050.FusionFurnace', OWNER, 100, 260);
  g.make('u2050.CommandHub', ALLY, 400, 2800);
  g.make('u2050.Hideout', THIRD, 2800, 2800);
  g.run(2);
  return { g, silo, hub };
}

type Cell = [cx: number, cy: number];
const covered = (g: U2050World, p: number, [cx, cy]: Cell): boolean => g.world.vision.cell(p, cx, cy) === 'fogged';

/**
 * Steps `until` ticks one at a time and, after each, checks the cells: for owner and ally `open` cells are clear while `k` is in [1, closesAt) and covered from `closesAt` on, `shut` cells are covered at every k;
 * the third player has every cell covered at every k. Returns nothing: every check is an expect.
 */
function watch(g: U2050World, open: Cell[], shut: Cell[], closesAt: number, until: number): void {
  for (let k = 1; k <= until; k++) {
    g.run(1);
    for (const p of [OWNER, ALLY]) {
      for (const c of open) if (covered(g, p, c) !== (k >= closesAt)) expect.fail(`player ${p} cell ${c} at tick ${k}: covered is ${covered(g, p, c)}`);
      for (const c of shut) if (!covered(g, p, c)) expect.fail(`player ${p} cell ${c} at tick ${k}: not covered`);
    }
    for (const c of [...open, ...shut]) if (!covered(g, THIRD, c)) expect.fail(`the third player lost its cover at ${c} at tick ${k}`);
  }
}

describe('the shield clears where a 2050 superweapon strikes', () => {
  it('Nanite Cloud: owner and ally see through 8 cells round it for its 600 ticks and 150 more, then the shield is whole; 9 cells out and the third player stay covered', () => {
    const { g } = scene();
    g.make('u2050.DroneCloudSwarm', OWNER, 1500, 1300);
    // the centre, and 8 cells out either side along the row, are open; 9 cells out either side stay covered (a hole of 2.5 times the radius would be 15 cells)
    watch(g, [[37, 32], [45, 32], [29, 32]], [[46, 32], [28, 32]], 750, 760);
  });

  it('Contagion: owner and ally see through 4 cells round the seed while it lives (361 ticks) and 150 more, then the shield is whole; 5 cells out and the third player stay covered', () => {
    const { g } = scene();
    g.make('u2050.ContagionSeed', OWNER, 1500, 1300);
    const ram = g.make('u2050.Ram', VICTIM, 1500, 1340); // a machine to infect: 12 hits of 20 on a hull that lasts them
    ram.slots.body!.maxHealth = 100000;
    ram.slots.body!.health = 100000;
    watch(g, [[37, 32], [41, 32], [33, 32]], [[42, 32], [32, 32]], 511, 520);
  });

  it('Contagion with nothing to infect: the seed is gone in the tick it starts, before the vision step sees it, so no hole opens (nothing landed)', () => {
    const { g } = scene();
    g.make('u2050.ContagionSeed', OWNER, 1500, 1300);
    watch(g, [], [[37, 32], [41, 32]], 0, 160);
  });

  it('Deep Bore: owner and ally see through 2 cells either side of the whole drawn line from the press until the run ends (290 ticks) and 150 more; the third player stays covered', () => {
    const { g, silo } = scene();
    g.world.enqueue({ type: 'specialPower', player: OWNER, objects: [silo.id], power: BORE, pos: { x: 1300, y: 1300 }, to: { x: 1700, y: 1300 } } as never);
    // along the line (cells 32 to 42 at row 32) and 2 cells either side, 2 cells beyond each end; 3 cells off the line, and 3 cells beyond each end, stay covered
    watch(g, [[37, 32], [37, 34], [37, 30], [30, 32], [44, 32]], [[37, 35], [37, 29], [29, 32], [45, 32]], 441, 450);
  });

  it('see and shoot: a unit of the victim in the hole is targetable for the owner, and not for the third player', () => {
    const { g } = scene();
    g.make('u2050.DroneCloudSwarm', OWNER, 1500, 1300);
    const ram = g.make('u2050.Ram', VICTIM, 1500, 1300);
    g.run(1);
    expect(g.world.vision.sightOf(OWNER, ram)).toBe('visible');
    expect(g.world.vision.sightOf(ALLY, ram)).toBe('visible');
    expect(g.world.vision.sightOf(THIRD, ram)).toBe('obscured');
  });
});

describe('a checkpoint taken while a hole is lingering', () => {
  it('restores into a fresh world and the hole closes at the same tick: 150 ticks after the cloud, saved 700 ticks in', () => {
    const { g } = scene();
    g.make('u2050.DroneCloudSwarm', OWNER, 1500, 1300);
    g.run(700);
    expect(covered(g, OWNER, [37, 32])).toBe(false); // the cloud is gone (tick 600) and the hole still open
    const saved = JSON.parse(JSON.stringify(g.world.checkpoint())) as ReturnType<typeof g.world.checkpoint>;
    const fresh = u2050World(1, instantReload, 300, undefined, players);
    fresh.world.restore(saved as never);
    expect(fresh.world.hash()).toBe(g.world.hash());
    for (let k = 1; k <= 60; k++) {
      g.run(1);
      fresh.run(1);
      // 700 ticks in is tick 702 after the two set-up ticks: the hole closes on the 750th tick after the cloud, so on the 50th of these
      expect(covered(fresh, OWNER, [37, 32]), `restored world at +${k}`).toBe(k >= 50);
      expect(covered(g, OWNER, [37, 32]), `original at +${k}`).toBe(k >= 50);
    }
    expect(fresh.world.hash()).toBe(g.world.hash());
  });
});

// The same worlds on the code before this change (946b2e903) hashed to these values: with no object declaring a strike sight (the content here has the component taken out and `strikeHoleScale` removed) and
// no bore run, nothing the strike sight added is read, written or hashed, on an open map and on the fog of war alike.
// The generals track's rules (five ranks, the general upgrades) move every 2050 world, so the values are those of that track before it took the strike hole (4c524883a, this test run on it): the same
// four and four on the merged tree. They moved again with main 9ab0d8733 (merged 4cdd8d378) and the rank thresholds (e5add72a6), which change the rules every world here loads (the worlds hold no strike sight, so nothing
// the strike sight added is in them: the test's own edit strips it). Re-pinned from the run on the end-pass tree (2026-12-13); not re-measured on 946b2e903, whose rules this track no longer has.
// Re-pinned for the Nanite Cloud rebalance (radius 225, 75 a second): the cloud now reaches the Command Hub 200 away in these worlds, so the hashes move. With the cloud's main numbers (7.5, 150) the
// old values come back exactly, so the move is the cloud's own change and nothing the strike sight added.
const withoutStrikeSight = (files: RulesFiles): void => {
  for (const o of files['objects']!.entries as { components?: { type: string }[] }[]) if (o.components !== undefined) o.components = o.components.filter((c) => c.type !== 'strikeSight');
  delete visionOf(files)['strikeHoleScale'];
};
function hashes(edit: (files: RulesFiles) => void): string[] {
  const { g } = scene((files) => { withoutStrikeSight(files); edit(files); });
  g.make('u2050.DroneCloudSwarm', OWNER, 1500, 1300);
  g.make('u2050.ContagionSeed', OWNER, 1500, 1300);
  const ram = g.make('u2050.Ram', VICTIM, 1500, 1340);
  ram.slots.body!.maxHealth = 100000;
  ram.slots.body!.health = 100000;
  const out: string[] = [];
  for (const n of [1, 299, 400, 400]) { g.run(n); out.push(String(g.world.hash())); }
  return out;
}

describe('a world with no declared strike sight', () => {
  // 2026-12-23: re-pinned over the Kiln +10% health, -10% cost and the Host and Ironclad retune (content only).
  // re-pinned over the merged Kiln generals K0 to K12 (content only: new units, generals, powers; the engine code does not touch an open map's first ticks). Earlier: re-pinned over K11 (the Firebreak: a power, a science and a helper object in the content the hash covers; verified green at 2628026d3 and red at bcb472309, same values on the merged tree) and the Kiln pass: its new templates and components change the content the hash covers; the layout checks above are unchanged
  it('an open map hashes at ticks 3, 302, 702 and 1102 exactly as it did before', () => {
    expect(hashes(() => undefined)).toEqual(['963357306', '972354593', '3749960510', '1323974148']); // generals-null: re-pinned over the Null Directive generals (content only; was 1022911537...). Earlier, merge: re-pinned over main (the Fray tree) merged with the Kiln generals
  });

  it('the fog of war (no open mode) hashes exactly as it did before', () => {
    expect(hashes((files) => { delete visionOf(files)['mode']; delete visionOf(files)['holeScale']; })).toEqual(['1478344387', '2765263100', '3050446667', '4202781301']); // generals-null: re-pinned over the Null Directive generals (content only; was 1555896216...). Earlier, merge: re-pinned over main (the Fray tree) merged with the Kiln generals
  });
});
