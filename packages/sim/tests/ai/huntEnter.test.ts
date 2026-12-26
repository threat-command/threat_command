// `commandButtonHunt` with the enter buttons (EA CommandButtonHuntUpdate.cpp:230-246, 371-393; docs/components/command-button-hunt.md): the nearest valid target, by the same verdict as the
// control bar's cursor, hunted every 30 ticks while the unit is idle.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { hasStatus, setStatus } from '../../src/core/status';
import { commandButtonHuntOf } from '../../src/ai/commandButtonHunt';
import { cWorld } from '../fixtures/glaCWorld';

type W = ReturnType<typeof cWorld>;
const hunt = (w: W, who: SimObject, button: string, player = 1) => w.world.enqueue({ type: 'commandButtonHunt', player, objects: [who.id], button }, 'ai');
const enters = (events: readonly { type: string }[]) => events.filter((e) => e.type === 'hijacked' || e.type === 'carBombMade' || e.type === 'sabotaged');

describe('hijack hunt', () => {
  it('takes the NEAREST valid enemy vehicle, not the first in id order and not a nearer one that is not an enemy', () => {
    const w = cWorld();
    const far = w.spawn('fxgc.Jeep', 2, 700, 100);
    const mid = w.spawn('fxgc.Jeep', 2, 400, 100);
    const ally = w.spawn('fxgc.Jeep', 4, 160, 100); // nearer, an ally of the hunter
    const structure = w.spawn('fxgc.Hut', 2, 180, 160); // nearer, an enemy, but not a vehicle
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    hunt(w, hij, 'fxg.CmdHijack');
    const events = w.until(() => mid.owner === 1, 600);
    expect(mid.owner).toBe(1);
    expect(far.owner).toBe(2);
    expect(ally.owner).toBe(4);
    expect(structure.owner).toBe(2);
    expect(enters(events)).toEqual([expect.objectContaining({ type: 'hijacked', vehicle: mid.id })]);
  });

  it('skips a hidden vehicle (stealthed and undetected) and a vehicle the verdict refuses (immune to capture)', () => {
    const w = cWorld();
    const van = w.spawn('fxgc.Van', 2, 160, 100); // immune to capture: the nearest, refused by the verdict
    const hidden = w.spawn('fxgc.Jeep', 2, 200, 100);
    setStatus(hidden.status, 'stealthed'); // no stealth module to undo it: hidden from the hunt for good
    const good = w.spawn('fxgc.Jeep', 2, 500, 100);
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    hunt(w, hij, 'fxg.CmdHijack');
    w.until(() => good.owner === 1, 700);
    expect(good.owner).toBe(1);
    expect(van.owner).toBe(2);
    expect(hidden.owner).toBe(2);
  });

  it('waits while it is busy and ends when somebody else gives an order', () => {
    const w = cWorld();
    const jeep = w.spawn('fxgc.Jeep', 2, 900, 100);
    const hij = w.spawn('fxgc.Hijacker', 1, 100, 100);
    hunt(w, hij, 'fxg.CmdHijack');
    w.step(40);
    expect(commandButtonHuntOf(hij)?.current()).toBe('fxg.CmdHijack');
    w.world.enqueue({ type: 'move', player: 1, objects: [hij.id], to: { x: 100, y: 500 } }); // a player order
    w.step(40);
    expect(commandButtonHuntOf(hij)?.current()).toBe('');
    w.step(300);
    expect(jeep.owner).toBe(2);
  });

  it('a unit that has no such module hunts nothing (a pack that predates the modules)', () => {
    const w = cWorld();
    w.spawn('fxgc.Jeep', 2, 200, 100);
    const rebel = w.spawn('fxgc.Hijacker', 1, 100, 100);
    // the Hijacker has no car-bomb module: the car bomb button is not in its set, so the hunt does not start
    hunt(w, rebel, 'fxg.CmdCarBomb');
    w.step(60);
    expect(commandButtonHuntOf(rebel)?.current()).toBe('');
  });
});

describe('car bomb hunt', () => {
  it('takes the nearest NEUTRAL car: not an enemy\'s, not an ally\'s, not an unmanned one', () => {
    const w = cWorld();
    w.spawn('fxgc.Car', 2, 150, 100); // an enemy car: nearest, not neutral
    w.spawn('fxgc.Car', 4, 170, 100); // an ally's
    w.spawn('fxgc.Car', 0, 190, 100); // unmanned: owned by nobody
    const civ = w.spawn('fxgc.Car', 5, 450, 100);
    const far = w.spawn('fxgc.Car', 5, 800, 100);
    const t = w.spawn('fxgc.Terrorist', 1, 100, 100);
    hunt(w, t, 'fxg.CmdCarBomb');
    w.until(() => civ.owner === 1, 700);
    expect(civ.owner).toBe(1);
    expect(far.owner).toBe(5);
  });
});

describe('sabotage hunt', () => {
  it('takes the nearest sabotage-able enemy building, passing a nearer one the Saboteur has no module for', () => {
    const w = cWorld();
    w.spawn('fxgc.Wall', 2, 200, 100); // nearest: refused by every module
    const plant = w.spawn('fxgc.Plant', 2, 450, 100);
    const far = w.spawn('fxgc.Depot', 2, 900, 100);
    const sab = w.spawn('fxgc.Saboteur', 1, 100, 100);
    hunt(w, sab, 'fxg.CmdSabotage');
    const events = w.until(() => hasStatus(sab.status, 'destroyed'), 700);
    expect(events.filter((e) => e.type === 'sabotaged')).toEqual([expect.objectContaining({ target: plant.id, building: 'powerPlant' })]);
    expect(far.owner).toBe(2);
    expect(w.world.players[2]?.money).toBe(5000);
  });
});
