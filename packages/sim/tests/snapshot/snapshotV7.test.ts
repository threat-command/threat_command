// Snapshot v7 (the superweapon view; docs/components/superweapons.md): the Particle Uplink Cannon's status and live beam point in every player block (`PlayerBlock.uplinks`), and a paused or
// unpowered superweapon keeping its public-timer row with the time frozen (`PowerView.paused`, `PowerView.unpowered`). Read-only: none of it is in the world hash (the first test).
import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot, particleUplinkOf } from '../../src';
import { m6bAWorld } from '../fixtures/m6bAWorld';

const AIM = { x: 1000, y: 1000 };

/** The tower (ready at 7200) fired at tick 7300 by a human (`player`: steerable) or the AI (the "S" curve). */
function fired(source: 'player' | 'ai') {
  const w = m6bAWorld();
  const tower = w.spawn('fxa.BeamTower', 1, 300, 300);
  w.step(7300 - w.world.tick - 1);
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [tower.id], power: 'fxa.PowerBeam', pos: AIM }, source);
  w.step(1);
  return { w, tower, FIRE: w.world.tick, handle: particleUplinkOf(tower)! };
}
const uplinksOf = (w: ReturnType<typeof m6bAWorld>, viewer?: number) => decodeSnapshot(encodeSnapshot(w.world, viewer)).players[1]!.uplinks;

describe('PlayerBlock.uplinks', () => {
  it('lists the firing cannon with EA\'s status name, the fire point before the beam is down, and the same to an enemy viewer', () => {
    const { w, tower } = fired('player');
    expect(uplinksOf(w)).toEqual([{ source: tower.id, status: 'firing', x: AIM.x, y: AIM.y, beam: false }]);
    expect(uplinksOf(w, 2)).toEqual(uplinksOf(w, 1));
    w.step(80); // the beam reaches the ground 75 ticks after the order
    expect(uplinksOf(w)[0]).toMatchObject({ status: 'firing', beam: true });
  });

  it('follows the steered beam: the point is the handle\'s target (as a float32), and it has left the fire point', () => {
    const { w, handle } = fired('player');
    w.step(80);
    handle.setOverridableDestination({ x: 1300, y: 1000 });
    w.step(45);
    const u = uplinksOf(w)[0]!;
    expect(u.x).toBe(Math.fround(handle.target().x));
    expect(u.y).toBe(Math.fround(handle.target().y));
    expect(u.x).toBeGreaterThan(AIM.x + 20);
    expect(u.x).toBeLessThan(1300);
  });

  it('follows the AI\'s swath: the beam point wanders off the fire point along the "S" curve', () => {
    const { w, handle } = fired('ai');
    w.step(75 + 90);
    const u = uplinksOf(w)[0]!;
    expect(u.beam).toBe(true);
    expect(Math.hypot(u.x - AIM.x, u.y - AIM.y)).toBeGreaterThan(10);
    expect(u.x).toBe(Math.fround(handle.target().x));
  });

  it('goes through EA\'s statuses in order, the beam coming down and going away, and ends packing with the beam gone', () => {
    const { w, handle, tower } = fired('player');
    const seen: string[] = [];
    let beamSeen = false;
    for (let i = 0; i < 600; i++) {
      w.step(1);
      const u = uplinksOf(w)[0]!;
      expect(u.status).toBe(handle.status());
      if (seen[seen.length - 1] !== u.status) seen.push(u.status);
      if (u.beam) beamSeen = true;
    }
    expect(seen).toEqual(['firing', 'postfire', 'packing']);
    expect(beamSeen).toBe(true);
    const last = uplinksOf(w)[0]!;
    expect(last).toMatchObject({ source: tower.id, status: 'packing', beam: false });
  });

  it('a cannon that has not fired is listed idle at its own place, then charging, with no beam', () => {
    const w = m6bAWorld();
    const tower = w.spawn('fxa.BeamTower', 1, 300, 300);
    expect(uplinksOf(w)).toEqual([{ source: tower.id, status: 'idle', x: 300, y: 300, beam: false }]);
    w.step(6900);
    expect(uplinksOf(w)).toEqual([{ source: tower.id, status: 'charging', x: 300, y: 300, beam: false }]);
  });

  it('is view data only: reading it changes nothing in the world hash', () => {
    const { w } = fired('player');
    const before = w.world.hash();
    uplinksOf(w);
    uplinksOf(w, 2);
    expect(w.world.hash()).toBe(before);
  });
});

describe('a superweapon that is not counting down keeps its public-timer row', () => {
  // the 2050 setting: a disabled edge pauses the object's powers (Zero Hour's recorded games predate it)
  const pausing = { extend: ((r: { gameData: object }) => ({ ...r, gameData: { ...r.gameData, pausePowersWhenDisabled: true } })) as never };
  const row = (w: ReturnType<typeof m6bAWorld>) => decodeSnapshot(encodeSnapshot(w.world)).players[1]!.publicTimers.find((t) => t.power === 'fxa.PowerBeam');

  it('unpowered: the row stays, paused and unpowered, the time left frozen, and it resumes where it stopped', () => {
    const w = m6bAWorld(pausing);
    const tower = w.spawn('fxa.BeamTower', 1, 300, 300);
    w.step(1000);
    const running = row(w)!;
    expect(running).toMatchObject({ paused: false, unpowered: false });
    w.world.setDisabled(tower, 'underpowered', true);
    w.step(1);
    const stopped = row(w)!;
    expect(stopped).toMatchObject({ paused: true, unpowered: true });
    const left = stopped.readyTick - w.world.tick;
    w.step(300);
    const later = row(w)!;
    expect(later.readyTick - w.world.tick).toBe(left); // frozen
    expect(later.percent).toBe(stopped.percent);
    w.world.setDisabled(tower, 'underpowered', false);
    w.step(1);
    const back = row(w)!;
    expect(back).toMatchObject({ paused: false, unpowered: false });
    expect(back.readyTick - w.world.tick).toBe(left - 1); // the one tick it has run since it was switched back on
  });

  it('paused by something else (EMP): the row stays, paused but not unpowered', () => {
    const w = m6bAWorld(pausing);
    const tower = w.spawn('fxa.BeamTower', 1, 300, 300);
    w.step(100);
    w.world.setDisabled(tower, 'emp', true);
    w.step(1);
    expect(row(w)).toMatchObject({ paused: true, unpowered: false });
  });

  it('a destroyed structure still drops out', () => {
    const w = m6bAWorld();
    const tower = w.spawn('fxa.BeamTower', 1, 300, 300);
    w.step(10);
    w.world.destroy(tower.id);
    w.step(1);
    expect(row(w)).toBeUndefined();
  });
});
