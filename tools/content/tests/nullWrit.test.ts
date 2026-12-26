// The Writ, the Null Directive's siege walker (docs/plans/2050-go-forward.md C5): built at the Fabricator once Escalation Protocol is bought, heavy on power, and it shells a
// structure from beyond the structure's own reach. Read on the committed 2050 ruleset in the real sim.
import { describe, expect, it } from 'vitest';
import { canMakeUnit } from '@threat-command/sim';
import { U2050_FACTIONS } from '../../../packages/mapkit/cli/u2050Host';
import { u2050World } from '../../../packages/sim/tests/fixtures/u2050';
import { entriesOf, objectOf, toolchain } from './helpers';

type Any = Record<string, any>;
const GATE = 'u2050.Upgrade_EscalationProtocol';
const WRIT = 'u2050.Writ';
const ND = 1;
const KILN = 2;
const PLAYERS = [
  { index: 1, faction: U2050_FACTIONS.NullDirective, color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' as const }] },
  { index: 2, faction: U2050_FACTIONS.Kiln, color: 2, money: 0, relations: [{ with: 1, relation: 'enemies' as const }] },
];

describe('the Writ on the ruleset', () => {
  it('is a Null Directive entry in its roster, on the Fabricator\'s bar, behind Escalation Protocol alone, at $1,500 and 16 s', () => {
    const { built } = toolchain();
    expect(objectOf(built, WRIT)).toMatchObject({ faction: 'u2050.FactionNullDirective', cost: { money: 1500, buildTimeSec: 16 } });
    expect(built.roster.objects).toContain(WRIT);
    expect(objectOf(built, WRIT).prerequisites).toEqual([{ upgrade: GATE }]);
    const sets = entriesOf(built, 'commandSets') as Any[];
    expect(sets.find((s) => s['id'] === 'u2050.Set_Fabricator')!.slots.map((s: Any) => s.command)).toContain('u2050.Cmd_TrainWrit');
  });
});

describe('the Writ in the sim', () => {
  it('a Fabricator refuses a Writ until the player owns Escalation Protocol, then builds it', () => {
    const w = u2050World(1, undefined, 1000, undefined, PLAYERS);
    const fabricator = w.make('u2050.Fabricator', ND, 300, 300);
    const writ = w.world.content.template(WRIT)!;
    expect(canMakeUnit(w.world, fabricator, writ)).toBe('needsUpgrade');
    w.world.services.economy.addPlayerUpgrade(ND, GATE);
    expect(canMakeUnit(w.world, fabricator, writ)).toBeNull();
  });

  it('draws 6 power for as long as it lives (the Mandate\'s draw, the heaviest in the faction)', () => {
    const w = u2050World(1, undefined, 1000, undefined, PLAYERS);
    const base = w.world.players[1]!.energyConsumption;
    const writ = w.make(WRIT, ND, 300, 300);
    expect(w.world.players[1]!.energyConsumption - base).toBe(6);
    w.world.enqueue({ type: 'debug.kill', player: ND, objects: [writ.id] });
    w.run(120);
    expect(w.world.players[1]!.energyConsumption).toBe(base);
  });

  it('shells a Blockhouse from 400 away, beyond the 330 reach of its gun, without walking in, and the Blockhouse never fires at it', () => {
    const w = u2050World(1, undefined, 1000, undefined, PLAYERS);
    const writ = w.make(WRIT, ND, 200, 300);
    const house = w.make('u2050.Blockhouse', KILN, 600, 300);
    const hp = house.slots.body!.health;
    w.world.enqueue({ type: 'attackObject', player: ND, objects: [writ.id], target: house.id });
    const events = w.run(30 * 30);
    expect(events.some((e) => e.type === 'weaponFired' && e.source === writ.id)).toBe(true);
    expect(house.slots.body!.health).toBeLessThan(hp);
    expect(events.some((e) => e.type === 'weaponFired' && e.source === house.id)).toBe(false);
    expect(writ.pos.x).toBeLessThan(220);
  });

  it('holds its fire on a unit inside its minimum range', () => {
    const w = u2050World(1, undefined, 1000, undefined, PLAYERS);
    const writ = w.make(WRIT, ND, 300, 300);
    const rigger = w.make('u2050.Rigger', KILN, 380, 300); // a builder with no gun, 80 away: inside the shell's minimum range
    const hp = rigger.slots.body!.health;
    w.world.enqueue({ type: 'attackObject', player: ND, objects: [writ.id], target: rigger.id });
    const events = w.run(30 * 30);
    expect(events.some((e) => e.type === 'weaponFired' && e.source === writ.id)).toBe(false);
    expect(rigger.slots.body!.health).toBe(hp);
  });
});
