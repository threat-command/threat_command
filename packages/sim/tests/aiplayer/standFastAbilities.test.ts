// Stand Fast as a defence (aiplayer/doctrine/standFast.ts, A1b). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the controller drives it; the content is the 2050
// rules. A held card, a ready Command Hub and a hard-light wall or Canopy dome that is hurt with enemy units standing by it: the rule presses Stand Fast and the sim accepts it. A full wall, an empty
// field, a far enemy and a missing card press nothing. Hard-coded expected values.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, DamageInfo, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const POWER = 'u2050.Power_StandFast';
const CARD = 'u2050.Science_StandFast';

/** A hit with no weapon: a wall's body takes it whole. */
const hit = (amount: number): DamageInfo => ({ source: null, sourcePlayer: FOE, damageType: 'unresistable', deathType: 'normal', amount, weapon: null });
/** An enemy weapon hit: a dome soaks it. */
const shot = (amount: number): DamageInfo => ({ source: null, sourcePlayer: FOE, damageType: 'armorPiercing', deathType: 'normal', amount, weapon: 'u2050.Weapon_Test' });

function game(opts: { card?: boolean } = {}) {
  const w = u2050World(5, undefined, 150);
  const view = createReadonlyView(w.world);
  const hub = w.make('u2050.CommandHub', ME, 100, 800);
  if (opts.card !== false) w.world.services.economy.addScience(ME, CARD);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: 'u2050.Sabre', min: 1, max: 1 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  return { ...w, hub, ai, view, issued, events, tick };
}
const press = (c: Command): boolean => c.type === 'specialPower' && c.power === POWER;
const until = (g: ReturnType<typeof game>): number | undefined => g.world.players[ME]?.standFastUntil;

describe('the Stand Fast defence', () => {
  it('a hurt Hardline wall with a 1,100 enemy unit beside it: the AI presses Stand Fast, the sim accepts, and the wall doubles', () => {
    const g = game();
    const wall = g.make('u2050.HardlineWall', ME, 300, 800);
    g.make('u2050.Canopy', FOE, 500, 800); // an enemy unit of cost 1,100, 200 from the wall
    g.world.damage(wall.id, hit(300)); // 300 of 600 left: under 70%
    g.tick(40);
    const order = g.issued.find(press)!;
    expect(order, 'the rule presses Stand Fast').toBeDefined();
    expect(order.objects).toEqual([g.hub.id]);
    expect(g.events.filter((e) => e.type === 'commandRejected'), 'the sim accepts the press').toEqual([]);
    expect(until(g), 'the timer runs').toBeGreaterThan(g.world.tick);
    expect(g.world.get(wall.id)!.slots.body!.maxHealth).toBe(1200);
    expect(g.issued.filter(press).length, 'pressed once, not on every scan').toBe(1);
  });

  it('a Canopy whose dome is half spent with an enemy beside it: pressed; the same Canopy at full charge: not', () => {
    const g = game();
    const canopy = g.make('u2050.Canopy', ME, 300, 800);
    g.make('u2050.Canopy', FOE, 500, 800);
    g.tick(40);
    expect(g.issued.filter(press), 'a full dome is not under attack').toEqual([]);
    g.world.damage(canopy.id, shot(300)); // the dome soaks 300 of its 600
    g.tick(40);
    expect(g.issued.filter(press).length).toBe(1);
    expect(g.events.filter((e) => e.type === 'commandRejected')).toEqual([]);
  });

  it('nothing is pressed for a full wall, a hurt wall with no enemy near, an enemy beyond 450, a cheap enemy, or a missing card', () => {
    const full = game();
    full.make('u2050.HardlineWall', ME, 300, 800);
    full.make('u2050.Canopy', FOE, 500, 800);
    full.tick(60);
    expect(full.issued.filter(press), 'a wall nobody has hurt').toEqual([]);

    const alone = game();
    const w1 = alone.make('u2050.HardlineWall', ME, 300, 800);
    alone.world.damage(w1.id, hit(300));
    alone.tick(60);
    expect(alone.issued.filter(press), 'no enemy on the map').toEqual([]);

    const far = game();
    const w2 = far.make('u2050.HardlineWall', ME, 300, 800);
    far.make('u2050.Canopy', FOE, 1000, 800); // 700 away
    far.world.damage(w2.id, hit(300));
    far.tick(60);
    expect(far.issued.filter(press), 'the enemy is beyond 450').toEqual([]);

    const cheap = game();
    const w3 = cheap.make('u2050.HardlineWall', ME, 300, 800);
    cheap.make('u2050.Warden', FOE, 400, 800);
    cheap.world.damage(w3.id, hit(300));
    cheap.tick(60);
    expect(cheap.issued.filter(press), 'one infantryman is not an attack').toEqual([]);

    const none = game({ card: false });
    const w4 = none.make('u2050.HardlineWall', ME, 300, 800);
    none.make('u2050.Canopy', FOE, 500, 800);
    none.world.damage(w4.id, hit(300));
    none.tick(60);
    expect(none.issued.filter(press), 'the card is not held').toEqual([]);
  });
  it('a disabled Command Hub is not pressed; the press comes once the disable ends', () => {
    const g = game();
    const wall = g.make('u2050.HardlineWall', ME, 300, 800);
    g.make('u2050.Canopy', FOE, 500, 800);
    g.world.damage(wall.id, hit(300));
    g.world.setDisabled(g.world.get(g.hub.id)!, 'held', true);
    g.tick(40);
    expect(g.issued.filter(press), 'the hub is disabled: no order').toEqual([]);
    g.world.setDisabled(g.world.get(g.hub.id)!, 'held', false);
    g.tick(40);
    expect(g.issued.filter(press).length, 'pressed once the disable ends').toBe(1);
  });
});
