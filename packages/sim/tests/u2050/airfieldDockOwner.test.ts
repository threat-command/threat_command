// Who may be ordered down onto an airfield (`enter`): the aircraft's own side, the airfields it returns to by itself (jet-ai.md R5). Another faction's Airstrip that is one's own (captured)
// or an ally's takes a Shade; an enemy's does not (EA `canEnterObject` and `canGetRepairedAt`: never an enemy's field).
import { describe, expect, it } from 'vitest';
import type { PlayerSetup } from '../../src';
import { parkingOf } from '../../src/airfield';
import { airborne } from '../fixtures/airfieldRefill';
import { u2050World } from '../fixtures/u2050';

const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'allies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionKiln', color: 3, money: 100000, relations: [{ with: 1, relation: 'allies' }] },
];

describe('ordering an aircraft onto another faction\'s Airstrip', () => {
  for (const [whose, owner, lands] of [['its own (captured)', 1, true], ['an ally\'s', 3, true], ['an enemy\'s', 2, false]] as const) {
    it(`${whose} Airstrip ${lands ? 'takes it onto a pad' : 'refuses it'}`, () => {
      const w = u2050World(3, undefined, 300, undefined, PLAYERS);
      for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 800, 800]] as const) w.make(`u2050.${t}`, 1, x, y);
      const deck = w.world.objects().find((o) => o.template.id === 'u2050.FlightDeck')!;
      const strip = w.make('u2050.Airstrip', owner, 1400, 800);
      w.run(30);
      const shade = airborne(w, deck, 0);
      w.run(2);
      w.world.enqueue({ type: 'enter', player: 1, objects: [shade.id], target: strip.id });
      const rejected = w.run(1).some((e) => e.type === 'commandRejected');
      expect(rejected).toBe(!lands);
      const parked = w.until(() => parkingOf(strip)!.spaceIndex(shade.id) >= 0 && Math.hypot(shade.pos.x - strip.pos.x, shade.pos.y - strip.pos.y) < 80 && shade.pos.z < 30, 900);
      expect(parked).toBe(lands);
      expect(shade.producer).toBe(lands ? strip.id : deck.id);
    });
  }
});
