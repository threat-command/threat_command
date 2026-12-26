// The HUD's read of the player's battle plan (`playerPanel().battlePlan`): the sim emits no `battlePlanChanged`, so the doctrine buttons and the badge are drawn from the modules.
import { describe, expect, it } from 'vitest';
import { playerBattlePlan, playerPanel } from '../../src';
import { m6bWorld } from '../fixtures/m6bWorld';

describe('playerBattlePlan', () => {
  it('is null for a player with no object that carries a battle plan', () => {
    const w = m6bWorld();
    expect(playerBattlePlan(w.world, 1)).toBeNull();
    expect(playerPanel(w.world, 1).battlePlan).toBeNull();
  });

  it('shows the chosen plan as pending while it unpacks, then active (210 ticks later), and never for the other player', () => {
    const w = m6bWorld();
    const centre = w.spawn('fx.StrategyCentre', 1, 500, 500);
    w.step(2);
    expect(playerBattlePlan(w.world, 1)).toEqual({ active: null, pending: null, sources: [centre.id] });
    w.world.enqueue({ type: 'battlePlan', player: 1, objects: [centre.id], plan: 'bombardment' });
    w.step(2);
    expect(playerBattlePlan(w.world, 1)).toEqual({ active: null, pending: 'bombardment', sources: [centre.id] });
    expect(playerBattlePlan(w.world, 2)).toBeNull();
    for (let i = 0; i < 260; i++) w.step(1);
    expect(playerPanel(w.world, 1).battlePlan).toEqual({ active: 'bombardment', pending: null, sources: [centre.id] });
  });

  it('switching plan keeps the new one pending until it is active', () => {
    const w = m6bWorld();
    const centre = w.spawn('fx.StrategyCentre', 1, 500, 500);
    w.step(2);
    w.world.enqueue({ type: 'battlePlan', player: 1, objects: [centre.id], plan: 'holdTheLine' });
    for (let i = 0; i < 260; i++) w.step(1);
    expect(playerBattlePlan(w.world, 1)?.active).toBe('holdTheLine');
    w.world.enqueue({ type: 'battlePlan', player: 1, objects: [centre.id], plan: 'searchAndDestroy' });
    w.step(2);
    expect(playerBattlePlan(w.world, 1)?.pending).toBe('searchAndDestroy');
  });

  it('reading it does not change the world hash', () => {
    const w = m6bWorld();
    const centre = w.spawn('fx.StrategyCentre', 1, 500, 500);
    w.world.enqueue({ type: 'battlePlan', player: 1, objects: [centre.id], plan: 'bombardment' });
    w.step(5);
    const before = w.world.hash();
    playerPanel(w.world, 1);
    expect(w.world.hash()).toBe(before);
  });
});
