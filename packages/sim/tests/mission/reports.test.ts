// A foundation does not make a participant of the victory service (4.1 Boot: a mission's player with no base fell with the first Core's building site).
import { describe, expect, it } from 'vitest';
import { createVictoryService } from '../../src';
import type { SimEvent, SimObject } from '../../src';
import { newStatusBits, setStatus } from '../../src/core/status';

/** A counting structure as the victory service reads it; `building` sets the under-construction status bit. */
const structure = (owner: number, status: number[]): SimObject => ({ id: owner, owner, status, template: { kinds: ['structure', 'mpCountForVictory'], components: [] } }) as unknown as SimObject;

describe('a first foundation', () => {
  it('lost, does not defeat its owner; a finished building lost does', () => {
    for (const finished of [false, true]) {
      const mine = newStatusBits();
      if (!finished) setStatus(mine, 'underConstruction', true);
      let objects = [structure(1, mine), structure(2, newStatusBits())];
      const events: SimEvent[] = [];
      const victory = createVictoryService({ players: [undefined, {}, {}] as never, objects: () => objects, tick: 1, emit: (e) => void events.push(e as SimEvent), kill: () => undefined, missionSpec: {} as never });
      victory.step();
      objects = [objects[1]!];
      victory.step();
      expect(victory.isDefeated(1)).toBe(finished);
    }
  });
});
