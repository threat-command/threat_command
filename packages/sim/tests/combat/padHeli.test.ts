// A Mantis built at the Flight Deck rises from its pad into the air layer (FI-6, ai/jet/control.ts `heliLegExit`). It was left in layer `ground`, so `canFieldLand` was false and Perch was refused
// for it, for the AI and a player alike. A Mantis put on the field (as the fixed-layout Perch tests do) is already in the air, which is why those tests never saw it.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';
import { jetControlOf } from '../../src/ai/jet';

describe('a pad-built Mantis', () => {
  it('is in the air layer once it has taken off, and Perch can land it', () => {
    const w = u2050World(5);
    for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 600, 600]] as const) w.make(`u2050.${t}`, 1, x, y);
    w.run(30);
    const deck = w.world.objects().find((o) => o.template.id === 'u2050.FlightDeck')!;
    w.world.enqueue({ type: 'train', player: 1, objects: [deck.id], template: 'u2050.Mantis' }, 'ai');
    let mantis = w.world.objects().find((o) => o.template.id === 'u2050.Mantis');
    for (let i = 0; i < 900 && mantis === undefined; i++) {
      w.run(1);
      mantis = w.world.objects().find((o) => o.template.id === 'u2050.Mantis');
    }
    expect(mantis, 'the Flight Deck produced a Mantis').toBeDefined();
    w.world.enqueue({ type: 'move', player: 1, objects: [mantis!.id], to: { x: 1000, y: 1000 } }, 'ai');
    w.run(600);
    expect(jetControlOf(mantis!)!.isFieldLanded()).toBe(false);
    expect(mantis!.layer).toBe('air');
    expect(jetControlOf(mantis!)!.canFieldLand()).toBe(true);
  });
});
