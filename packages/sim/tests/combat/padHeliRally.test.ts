// A Mantis built at the Flight Deck goes to the deck's rally point and stays there (solar.io, 2026-11-17: "Mantis still does not go to the rally point that is set").
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

describe('a Flight Deck rally point', () => {
  it('sends a new Mantis to the rally point and it stays there', () => {
    const w = u2050World(5);
    for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500], ['FlightDeck', 600, 600]] as const) w.make(`u2050.${t}`, 1, x, y);
    w.run(30);
    const deck = w.world.objects().find((o) => o.template.id === 'u2050.FlightDeck')!;
    w.world.enqueue({ type: 'setRally', player: 1, objects: [deck.id], to: { x: 1100, y: 900 } }, 'ai');
    w.run(2);
    w.world.enqueue({ type: 'train', player: 1, objects: [deck.id], template: 'u2050.Mantis' }, 'ai');
    let mantis = w.world.objects().find((o) => o.template.id === 'u2050.Mantis');
    for (let i = 0; i < 900 && mantis === undefined; i++) {
      w.run(1);
      mantis = w.world.objects().find((o) => o.template.id === 'u2050.Mantis');
    }
    expect(mantis, 'the Flight Deck produced a Mantis').toBeDefined();

    w.run(900);

    const d = Math.hypot(mantis!.pos.x - 1100, mantis!.pos.y - 900);
    expect(d).toBeLessThan(80);
  });
});
