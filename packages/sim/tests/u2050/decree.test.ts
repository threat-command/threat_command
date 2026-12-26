// Null Directive generals, slice N5 (docs/plans/2050-generals-null-build.md): the Decree, Colossus's rank 2 card unit, on the committed 2050 rules. A super-heavy walker with one heavy gun
// (range 300), at most two on the field. Only the Colossus general builds it (N8 wired it: the general's upgrade, its card science and the Escalation Protocol), so the tests grant those to the player
// through its setup, and a player without them is refused.
// Every expected number is written out here.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const NULL = 1;
const ARGENT = 2;
const ESCALATION = 'u2050.Upgrade_EscalationProtocol';
const WEAPON = 'u2050.Weapon_DecreeGun';
const SETUPS: PlayerSetup[] = [
  { index: NULL, faction: 'u2050.FactionNullDirective', color: 1, money: 200000, relations: [{ with: ARGENT, relation: 'enemies' }] },
  { index: ARGENT, faction: 'u2050.FactionArgent', color: 2, money: 100000 },
];

type Obj = { id: string; buildable?: string; kinds: string[]; maxSimultaneousOfType?: number; geometry: { majorRadius: number; minorRadius: number }; cost: { money: number } };
const find = (id: string, files: RulesFiles = loadU2050Files()): Obj => (files['objects']!.entries as Obj[]).find((o) => o.id === id)!;
const COLOSSUS = 'u2050.Upgrade_GeneralColossus';
const CARD = 'u2050.Science_Card_Colossus_R2_Decree';
const UNIT = 'u2050.Science_Unit_Decree'; // the card grants it on purchase (grantsSciences); a setup list grants only what it names
/** The Null player as a Colossus player (the general's upgrade, granted at tick 0 by the lobby, and the card's science) or as Standard. */
const setups = (colossus: boolean, card = true): PlayerSetup[] => [{ ...SETUPS[0]!, ...(colossus ? { upgrades: [COLOSSUS], sciences: card ? [CARD, UNIT] : [] } : {}) }, SETUPS[1]!];
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const decrees = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Decree');

/** A Null world with a Core, Reactors and a Fabricator, the Escalation Protocol bought, and the player a Colossus player with the Decree's card unless `colossus` is false (Standard) or `card` is. */
function world(colossus = true, card = true) {
  const g = u2050World(1, undefined, 300, undefined, setups(colossus, card));
  const core = g.make('u2050.Core', NULL, 100, 100);
  for (let i = 0; i < 4; i++) g.make('u2050.Reactor', NULL, 100 + i * 40, 160);
  const fab = g.make('u2050.Fabricator', NULL, 200, 100);
  g.world.enqueue({ type: 'upgrade', player: NULL, objects: [core.id], upgrade: ESCALATION });
  expect(g.until(() => g.world.players[NULL]!.upgrades.has(ESCALATION), 3600)).toBe(true);
  return { g, core, fab };
}

describe('the Decree in the rules', () => {
  it('is a Null machine vehicle that costs 3200, has a gun of range 300 and a limit of two; the Writ is not touched', () => {
    const d = find('u2050.Decree');
    expect(d.kinds).toContain('machine');
    expect(d.kinds).toContain('vehicle');
    expect(d.cost.money).toBe(3200);
    expect(d.maxSimultaneousOfType).toBe(2);
    const gun = (loadU2050Files()['weapons']!.entries as { id: string; range: number; minRange: number; damage: { type: string; primary: number } }[]).find((w) => w.id === WEAPON)!;
    expect([gun.range, gun.minRange, gun.damage.type, gun.damage.primary]).toEqual([300, 0, 'armorPiercing', 120]);
    const w = find('u2050.Writ');
    expect([w.geometry.majorRadius, w.geometry.minorRadius, w.cost.money]).toEqual([16, 12, 1500]);
  });

  it('keeps a collision footprint near the Writ\'s (19 by 14 against 16 by 12) so it fits the gaps a Writ fits', () => {
    const d = find('u2050.Decree');
    expect([d.geometry.majorRadius, d.geometry.minorRadius]).toEqual([19, 14]);
  });

  it('is the Colossus general\'s: buildable yes, its button on the Colossus Fabricator bar only, and a train order is refused to Standard and to Colossus without the card', () => {
    expect(find('u2050.Decree').buildable).toBe('yes');
    const sets = loadU2050Files()['commandSets']!.entries as { id: string; slots: { command: string }[] }[];
    expect(sets.filter((x) => x.slots.some((sl) => sl.command === 'u2050.Cmd_TrainDecree')).map((x) => x.id)).toEqual(['u2050.Set_Fabricator_Colossus']);
    for (const [colossus, card] of [[false, true], [true, false]] as const) {
      const { g, fab } = world(colossus, card);
      g.world.enqueue({ type: 'train', player: NULL, objects: [fab.id], template: 'u2050.Decree' });
      g.run(900);
      expect(g.events.filter((e) => e.type === 'commandRejected'), `colossus ${colossus} card ${card}`).toHaveLength(1);
      expect(decrees(g)).toHaveLength(0);
    }
  });
});

describe('the Decree in play', () => {
  it('is made at a Colossus player\'s Fabricator, walks 90 and more, and shoots a Workshop 280 away', () => {
    const { g, fab } = world();
    g.world.enqueue({ type: 'train', player: NULL, objects: [fab.id], template: 'u2050.Decree' });
    expect(g.until(() => decrees(g).length === 1, 3600)).toBe(true);
    const d = decrees(g)[0]!;
    const x0 = d.pos.x;
    g.world.enqueue({ type: 'move', player: NULL, objects: [d.id], to: { x: x0 + 100, y: d.pos.y } });
    g.run(900);
    expect(d.pos.x - x0).toBeGreaterThan(90);
    const target = g.make('u2050.Workshop', ARGENT, d.pos.x + 280, d.pos.y);
    g.world.enqueue({ type: 'attackObject', player: NULL, objects: [d.id], target: target.id });
    const before = hp(target);
    let fired = 0;
    for (let i = 0; i < 300; i++) for (const e of g.run(1)) if (e.type === 'weaponFired' && e.source === d.id && e.weapon === WEAPON) fired++;
    expect(fired).toBeGreaterThanOrEqual(2);
    expect(hp(target)).toBeLessThan(before);
  });

  it('can be queued a second time while one lives (so the refusal below is the limit, not the setup)', () => {
    const { g, fab } = world();
    g.make('u2050.Decree', NULL, 300, 200);
    g.world.enqueue({ type: 'train', player: NULL, objects: [fab.id], template: 'u2050.Decree' });
    expect(g.until(() => decrees(g).length === 2, 3600)).toBe(true);
    expect(g.events.filter((e) => e.type === 'commandRejected')).toHaveLength(0);
  });

  it('cannot be queued a third time while two live', () => {
    const { g, fab } = world();
    g.make('u2050.Decree', NULL, 300, 200);
    g.make('u2050.Decree', NULL, 300, 240);
    g.world.enqueue({ type: 'train', player: NULL, objects: [fab.id], template: 'u2050.Decree' });
    g.run(60);
    expect(g.events.filter((e) => e.type === 'commandRejected')).toHaveLength(1);
    g.run(1800);
    expect(decrees(g)).toHaveLength(2);
  });
});
