// Power sabotage (GLA milestone phase 0, decision G-D2; EA `Energy.cpp:73-105`, `Player.cpp:730`, `SabotagePowerPlantCrateCollide.cpp:141`): the player's supply ratio is 0 while the sabotage
// lasts, the player is browned out (powered buildings off, radar off), build times take the no-power rate, and the state ends the tick after the sabotage tick passes.
// Literal vectors: fixture:base's gameData (penalty modifier 1, speeds 0.5 / 0.8); a Ranger takes 5 s = 150 frames.
import { describe, expect, it } from 'vitest';
import { buildFrames } from '../../src';
import { glaWorld } from '../fixtures/glaWorld';

function setup() {
  const g = glaWorld();
  g.spawn('fx.PowerPlant', 2, 200, 200); // +5
  const patriot = g.spawn('fx.Patriot', 2, 300, 200); // -3
  const ranger = g.world.content.template('fx.Ranger')!;
  return { g, patriot, ranger };
}

describe('economy.sabotagePower', () => {
  it('ratio 0 and a brown-out while sabotaged; a Ranger takes the no-power rate (300 frames instead of 150)', () => {
    const { g, patriot, ranger } = setup();
    const eco = g.world.services.economy;
    const ratio = Math.fround(5 / 3);
    expect(eco.supplyRatio(2)).toBe(ratio);
    expect(eco.calcTimeToBuild(2, ranger)).toBe(150);
    expect(g.world.players[2]!.brownOut).toBe(false);
    eco.sabotagePower(2, g.world.tick + 900);
    expect(g.world.players[2]!.powerSabotagedUntil).toBe(900);
    expect(eco.supplyRatio(2)).toBe(0);
    expect(g.world.players[2]!.brownOut).toBe(true);
    expect(eco.calcTimeToBuild(2, ranger)).toBe(300); // 150 / max(0.5, 1 - 1 * 1) clamped to 0.8: rate 0.5
    expect(((patriot.disabled[0] ?? 0) & (1 << 6)) !== 0).toBe(true); // underpowered
    expect(buildFrames(5, 0, { penaltyModifier: 1, min: 0.5, max: 0.8 })).toBe(300);
    // other players are untouched
    expect(eco.supplyRatio(1)).toBe(0);
    expect(g.world.players[1]!.powerSabotagedUntil).toBe(0);
  });

  it('lasts through tick 899 and ends: back at tick 900 the ratio is the plant\'s again, the flags clear on the next tick', () => {
    const { g, patriot } = setup();
    const eco = g.world.services.economy;
    eco.sabotagePower(2, 900);
    g.step(899);
    expect(g.world.tick).toBe(899);
    expect(eco.supplyRatio(2)).toBe(0);
    g.step(1); // tick 900: the ratio no longer reads the sabotage (EA: frame < tillFrame), Player::update clears it only when frame > tillFrame
    expect(eco.supplyRatio(2)).toBe(Math.fround(5 / 3));
    expect(g.world.players[2]!.powerSabotagedUntil).toBe(900);
    expect(g.world.players[2]!.brownOut).toBe(true);
    g.step(1); // tick 901
    expect(g.world.players[2]!.powerSabotagedUntil).toBe(0);
    expect(g.world.players[2]!.brownOut).toBe(false);
    expect(((patriot.disabled[0] ?? 0) & (1 << 6)) !== 0).toBe(false);
  });

  it('a second sabotage keeps the later tick, never the earlier', () => {
    const { g } = setup();
    const eco = g.world.services.economy;
    eco.sabotagePower(2, 900);
    eco.sabotagePower(2, 400);
    expect(g.world.players[2]!.powerSabotagedUntil).toBe(900);
    eco.sabotagePower(2, 1200);
    expect(g.world.players[2]!.powerSabotagedUntil).toBe(1200);
  });

  it('is part of the state hash while it lasts, and a sabotage that never was (tick 0) leaves the hash as it was', () => {
    const { g } = setup();
    const clean = g.world.hash();
    g.world.services.economy.sabotagePower(2, 0); // the field stays 0: nothing is written, nothing changes
    expect(g.world.hash()).toBe(clean);
    g.world.services.economy.sabotagePower(2, 900);
    expect(g.world.hash()).not.toBe(clean);
  });

  it('the saboteur module reaches it through the enter-and-collide seam: the enemy\'s power goes off 900 ticks', () => {
    const { g } = setup();
    const sab = g.spawn('fxg.Saboteur', 1, 100, 200);
    const plant = g.world.objects().find((o) => o.template.id === 'fx.PowerPlant')!;
    g.world.enqueue({ type: 'enterAndCollide', player: 1, objects: [sab.id], target: plant.id, kind: 'sabotage' });
    g.step(150);
    expect(g.world.players[2]!.powerSabotagedUntil).toBeGreaterThan(g.world.tick);
    expect(g.world.services.economy.supplyRatio(2)).toBe(0);
  });
});
