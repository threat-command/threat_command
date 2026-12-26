// ai.deployStyle (docs/components/deploy-style.md). Fixture numbers: unpack 2,000 ms = 60 ticks, pack 1,000 ms = 30 ticks. The unit may not fire until it is deployed, and may not move until it
// is packed; an order that arrives mid-deploy is kept and carried out when the state ends; crossing orders reverse the half-done state.
import { describe, expect, it } from 'vitest';
import { deployStateOf } from '../../src/ai/deployStyle';
import { hasStatus } from '../../src/core/status';
import { cWorld } from '../fixtures/m6bCWorld';

const READY_TO_MOVE = 0;
const DEPLOY = 1;
const READY_TO_ATTACK = 2;
const UNDEPLOY = 3;

describe('ai.deployStyle', () => {
  it('deploys before it fires: no shot for 60 ticks after the order, then the tank gun fires at once', () => {
    const w = cWorld();
    const u = w.spawn('fxc.Deployer', 1, 400, 400);
    const bld = w.spawn('fxc.Building', 2, 520, 400); // 120 away: within the gun's 150
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [u.id], target: bld.id });
    w.step(1);
    const o = w.world.tick;
    let firstShot = -1;
    for (let i = 0; i < 200 && firstShot < 0; i++) {
      for (const e of w.step(1)) if (e.type === 'weaponFired') firstShot = w.world.tick;
    }
    expect(firstShot - o).toBeGreaterThanOrEqual(60);
    expect(firstShot - o).toBeLessThanOrEqual(64);
    expect(deployStateOf(u)).toBe(READY_TO_ATTACK);
    expect(hasStatus(u.status, 'deployed')).toBe(true);
  });

  it('a move order packs it first (30 ticks) and only then drives off; the deployed status is cleared at once', () => {
    const w = cWorld();
    const u = w.spawn('fxc.Deployer', 1, 400, 400);
    const bld = w.spawn('fxc.Building', 2, 520, 400);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [u.id], target: bld.id });
    w.step(100);
    expect(deployStateOf(u)).toBe(READY_TO_ATTACK);
    w.world.enqueue({ type: 'move', player: 1, objects: [u.id], to: { x: 250, y: 400 } });
    w.step(2);
    expect(deployStateOf(u)).toBe(UNDEPLOY);
    expect(hasStatus(u.status, 'deployed')).toBe(false);
    const x = u.pos.x;
    w.step(25);
    expect(u.pos.x).toBe(x); // still packing
    w.step(15);
    expect(deployStateOf(u)).toBe(READY_TO_MOVE);
    w.step(30);
    expect(u.pos.x).toBeLessThan(x - 3);
  });

  it('crossing orders: a move ordered halfway through the deploy turns the deploy back, taking the time already spent', () => {
    const w = cWorld();
    const u = w.spawn('fxc.Deployer', 1, 400, 400);
    const bld = w.spawn('fxc.Building', 2, 520, 400);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [u.id], target: bld.id });
    w.step(31);
    expect(deployStateOf(u)).toBe(DEPLOY);
    w.world.enqueue({ type: 'move', player: 1, objects: [u.id], to: { x: 250, y: 400 } });
    w.step(2);
    expect(deployStateOf(u)).toBe(UNDEPLOY);
    // 60 - 29 ticks of the unpack were left; the reversed undeploy takes the 29 already done... within a few ticks it is free to move
    w.until(() => deployStateOf(u) === READY_TO_MOVE, 100);
    expect(deployStateOf(u)).toBe(READY_TO_MOVE);
  });

  it('an attack order given while it packs is remembered and obeyed when it is packed (it then deploys again)', () => {
    const w = cWorld();
    const u = w.spawn('fxc.Deployer', 1, 400, 400);
    const bld = w.spawn('fxc.Building', 2, 520, 400);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [u.id], target: bld.id });
    w.step(100);
    w.world.enqueue({ type: 'move', player: 1, objects: [u.id], to: { x: 380, y: 400 } });
    w.step(5);
    expect(deployStateOf(u)).toBe(UNDEPLOY);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [u.id], target: bld.id });
    w.step(200);
    expect(deployStateOf(u)).toBe(READY_TO_ATTACK);
  });
});
