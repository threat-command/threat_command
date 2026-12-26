// Stealth and detectors, Milestone 6b (docs/components/stealth.md, stealth-detector.md; vectors tests/vectors/stealth.json). Every number is typed by hand from the rules in the specs,
// never recorded from the sim. Mutations 11 and 12 of the plan are the named tests below.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { stealthOf } from '../../src/vision/stealth';
import { detectorOf } from '../../src/vision/detector';
import vectors from '../vectors/stealth.json';
import { m6bWorld } from '../fixtures/m6bWorld';

const stealthed = (o: SimObject): boolean => hasStatus(o.status, 'stealthed');
const detected = (o: SimObject): boolean => hasStatus(o.status, 'detected');
const count = (events: SimEvent[], type: string): number => events.filter((e) => e.type === type).length;

describe('stealth: the delay', () => {
  it('ST1 an innate module stealths its delay after its first update: Sneaker delay 1,000 ms = 30 ticks, stealthed at tick 31', () => {
    const w = m6bWorld();
    const watcher = w.spawn('fx.Ranger', 1, 500, 500);
    const sneaker = w.spawn('fx.Sneaker', 2, 560, 500);
    w.step(30);
    expect(stealthed(sneaker)).toBe(false);
    expect(w.world.vision.sightOf(1, sneaker)).toBe('visible');
    w.step(1);
    expect(w.world.tick).toBe(31);
    expect(stealthed(sneaker)).toBe(true);
    expect(w.world.vision.sightOf(1, sneaker)).toBe('hidden');
    expect(w.world.vision.sightOf(2, sneaker)).toBe('visible');
    expect(watcher.owner).toBe(1);
  });

  it('ST2 a delay of 0 (the Pathfinder) stealths on the first update', () => {
    const w = m6bWorld();
    const p = w.spawn('fx.B.Pathfinder', 2, 560, 500);
    w.step(1);
    expect(stealthed(p)).toBe(true);
  });

  it('ST3 vector: the Fighter (delay 1,500 ms = 45 ticks) stealths 45 ticks after its first update, not before', () => {
    const w = m6bWorld();
    const f = w.spawn('fx.B.Fighter', 2, 560, 500);
    w.step(vectors.fighter.delayTicks);
    expect(stealthed(f)).toBe(false);
    w.step(1);
    expect(stealthed(f)).toBe(true);
  });
});

describe('stealth: forbidden conditions (mutation 12)', () => {
  it('ST4 the Pathfinder is hidden while it stands and visible while it moves; it stealths again after its delay (0) once it stops', () => {
    const w = m6bWorld();
    const watcher = w.spawn('fx.Ranger', 1, 500, 500);
    const p = w.spawn('fx.B.Pathfinder', 2, 560, 500);
    w.step(3);
    expect(stealthed(p)).toBe(true);
    expect(w.world.vision.sightOf(1, p)).toBe('hidden');
    w.world.enqueue({ type: 'move', player: 2, objects: [p.id], to: { x: 700, y: 560 } });
    const events = w.step(5);
    expect(stealthed(p)).toBe(false);
    expect(w.world.vision.sightOf(1, p)).not.toBe('hidden'); // moving: not stealthed, so only the ground decides
    expect(count(events, 'stealthRevealed')).toBe(1);
    // let it arrive and stop
    for (let i = 0; i < 400 && stealthed(p) === false; i++) w.step(1);
    expect(stealthed(p)).toBe(true);
    expect(watcher.owner).toBe(1);
  });

  it('ST5 stealth is dropped by a firing weapon and returns exactly delay + 1 ticks after the last shot (firingPrimary, 45 ticks): the last blocked update is the one after the shot', () => {
    const w = m6bWorld();
    const f = w.spawn('fx.B.Fighter', 2, 560, 500);
    w.step(vectors.fighter.delayTicks + 3);
    expect(stealthed(f)).toBe(true);
    const mark = w.spawn('fx.B.Target', 1, 620, 500); // inside the rifle's range: the idle fighter shoots at once
    let last = -1;
    for (let i = 0; i < 60; i++) {
      const ev = w.step(1);
      if (ev.some((e) => e.type === 'weaponFired' && e.source === f.id)) last = w.world.tick;
      if (last > 0 && w.world.tick >= last + 10) break;
    }
    expect(last).toBeGreaterThan(0);
    expect(stealthed(f)).toBe(false);
    // the shooting stops with the target
    w.world.kill(mark.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null });
    let lastShot = last;
    let stealthedAt = -1;
    for (let i = 0; i < 200 && stealthedAt < 0; i++) {
      const ev = w.step(1);
      if (ev.some((e) => e.type === 'weaponFired' && e.source === f.id)) lastShot = w.world.tick;
      if (stealthed(f)) stealthedAt = w.world.tick;
    }
    expect(stealthedAt).toBe(lastShot + vectors.fighter.delayTicks + 1);
  });

  it('ST6 a module with grantedBySpecialPower sleeps until a grant; a grant stealths it at once; withdrawing it clears stealth', () => {
    const w = m6bWorld();
    const d = w.spawn('fx.B.GrantedDozer', 2, 560, 500);
    w.step(100);
    expect(stealthed(d)).toBe(false);
    stealthOf(d)!.receiveGrant(true);
    expect(stealthed(d)).toBe(true);
    w.step(5);
    expect(stealthed(d)).toBe(true);
    stealthOf(d)!.receiveGrant(false);
    expect(stealthed(d)).toBe(false);
    w.step(100);
    expect(stealthed(d)).toBe(false);
  });

  it('ST7 upgrade.stealth gives the permission: the module is inert until the upgrade, then stealths after its delay', () => {
    const w = m6bWorld();
    const u = w.spawn('fx.B.Upgradable', 2, 560, 500);
    w.step(60);
    expect(stealthed(u)).toBe(false);
    expect(hasStatus(u.status, 'canStealth')).toBe(false);
    w.world.giveObjectUpgrade(u, 'fx.B.UpgradeStealth');
    expect(hasStatus(u.status, 'canStealth')).toBe(true);
    w.step(29);
    expect(stealthed(u)).toBe(false);
    w.step(3);
    expect(stealthed(u)).toBe(true);
  });

  it('ST8 RevealDistanceFromTarget: within 40 of its victim the object is detected by itself; the delay is its own', () => {
    const w = m6bWorld();
    const h = w.spawn('fx.B.Hider', 2, 560, 500);
    w.step(35);
    expect(stealthed(h)).toBe(true);
    const mark = w.spawn('fx.B.Target', 1, 640, 500);
    w.world.enqueue({ type: 'attackObject', player: 2, objects: [h.id], target: mark.id });
    // it walks up to its range (100) first, so it is not within 40 yet
    w.step(10);
    expect(detected(h)).toBe(false);
    mark.pos.x = h.pos.x + 30;
    mark.pos.y = h.pos.y;
    w.step(2);
    // EA returns from the update right after markAsDetected, so while the victim stays inside the distance the status itself is not written (StealthUpdate.cpp:712) ...
    expect(detected(h)).toBe(false);
    // ... it shows the first update after the victim is out of the distance again, and lasts the unit's stealth delay (1,000 ms = 30 ticks) from the last mark
    mark.pos.x = h.pos.x + 80;
    w.step(1);
    expect(detected(h)).toBe(true);
    w.step(28); // the last mark was the update two ticks before this one: expires 30 ticks after it, so detected through the 29th tick after the move-away
    expect(detected(h)).toBe(true);
    w.step(1);
    expect(detected(h)).toBe(false);
  });
});

describe('detectors', () => {
  it('DT1 a detector marks an enemy stealth object detected for its period plus one tick; the object is visible while it lasts and hidden again after', () => {
    const w = m6bWorld();
    const s = w.spawn('fx.Sneaker', 2, 560, 500);
    const scanner = w.spawn('fx.B.Scanner', 1, 520, 500);
    w.spawn('fx.Ranger', 1, 500, 540);
    let events: SimEvent[] = [];
    let at = -1;
    for (let i = 0; i < 80; i++) {
      events = events.concat(w.step(1));
      if (detected(s) && at < 0) at = w.world.tick;
    }
    expect(at).toBeGreaterThan(30); // not before it is stealthed
    expect(count(events, 'detected')).toBeGreaterThanOrEqual(1);
    expect(events.filter((e) => e.type === 'detected').every((e) => e.type === 'detected' && e.id === s.id && e.detector === scanner.id)).toBe(true);
    expect(w.world.vision.sightOf(1, s)).toBe('visible');
    // take the detector away: detection lapses `detectionRate + 1` = 16 ticks after the last mark at most
    w.world.kill(scanner.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null });
    w.step(vectors.detector.periodTicks + 3);
    expect(detected(s)).toBe(false);
    expect(w.world.vision.sightOf(1, s)).toBe('hidden');
  });

  it('DT2 a detector does not scan allies, nor anything out of range (100): the Sneaker 140 away stays stealthed', () => {
    const w = m6bWorld();
    const far = w.spawn('fx.Sneaker', 2, 660, 500);
    const mine = w.spawn('fx.Sneaker', 1, 520, 520);
    w.spawn('fx.B.Scanner', 1, 520, 500);
    w.step(100);
    expect(stealthed(far)).toBe(true);
    expect(detected(far)).toBe(false);
    expect(stealthed(mine)).toBe(true);
    expect(detected(mine)).toBe(false);
  });

  it('DT3 (mutation 11) ExtraRequiredKindOf narrows the search: the mine dozer finds a stealthed mine, not a stealthed infantry', () => {
    const w = m6bWorld();
    const mine = w.spawn('fx.B.StealthMine', 2, 540, 500);
    const sneaker = w.spawn('fx.Sneaker', 2, 560, 520);
    w.spawn('fx.B.MineDozer', 1, 500, 500);
    w.step(100);
    expect(stealthed(mine)).toBe(true);
    expect(detected(mine)).toBe(true); // the dozer's detector wants `mine`, and a mine is one
    expect(stealthed(sneaker)).toBe(true);
    expect(detected(sneaker)).toBe(false);
  });

  it('DT4 a disabled detector (the Strategy Center before search-and-destroy) scans only after setEnabled(true); range 0 means the vision range 200', () => {
    const w = m6bWorld();
    const s = w.spawn('fx.Sneaker', 2, 660, 500); // 150 from the radar: inside its vision range 200, outside a 100 range
    const radar = w.spawn('fx.B.Radar', 1, 510, 500);
    w.spawn('fx.Ranger', 1, 600, 500);
    w.step(100);
    expect(stealthed(s)).toBe(true);
    expect(detected(s)).toBe(false);
    expect(detectorOf(radar)!.enabled).toBe(false);
    detectorOf(radar)!.setEnabled(true);
    w.step(20);
    expect(detected(s)).toBe(true);
  });

  it('DT5 a stealthed object is not a valid target until detected (WeaponSet.cpp:496), for a human and for the computer alike', () => {
    const w = m6bWorld();
    const s = w.spawn('fx.Sneaker', 2, 560, 500);
    const r = w.spawn('fx.Ranger', 1, 520, 500);
    w.step(40);
    expect(stealthed(s)).toBe(true);
    const weapons = r.slots.weapons!;
    expect(weapons.chooseFor({ kind: 'object', id: s.id })).toBeNull();
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [r.id], target: s.id });
    w.step(30);
    expect(s.slots.body!.health).toBe(100);
    w.spawn('fx.B.Scanner', 1, 520, 520);
    w.step(40);
    expect(detected(s)).toBe(true);
    expect(weapons.chooseFor({ kind: 'object', id: s.id })).toBe('primary');
  });
});
