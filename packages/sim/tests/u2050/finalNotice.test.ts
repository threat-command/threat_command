// 2050 Null Directive N4: Final Notice (docs/plans/2050-generals-null-build.md slice N4, open question 2 defaults). The Decree is slice N5, so a Writ stands in for it: it gets the `finalNotice`
// marker by hand, and Lean Draw's Core component and button are turned into the capstone (`power.finalNotice`, own-object target) so the launch goes through the real `specialPower` command.
// While a notice runs the object is never chosen as a target, takes no weapon or field damage (healing and unresistable pass), and walks through units; buildings still stop it.
import { describe, expect, it } from 'vitest';
import { makeDamageInfo } from '../../src/combat/damage';
import { noticeRuns } from '../../src/combat/finalNotice';
import type { SimObject } from '../../src';
import { FOE, ND, ndWorld } from '../fixtures/u2050Nd';
import type { NdWorld } from '../fixtures/u2050Nd';
import type { RulesFiles } from '../fixtures/u2050';

type Entry = { id: string; components?: { type: string; config: Record<string, unknown> }[]; options?: string[] };
const entries = (files: RulesFiles, k: string): Entry[] => files[k]!.entries as Entry[];

const edit = (marked: boolean) => (files: RulesFiles): void => {
  if (marked) entries(files, 'objects').find((o) => o.id === 'u2050.Writ')!.components!.push({ type: 'finalNotice', config: {} });
  for (const sp of files['specialPowers']!.entries as { id: string; reloadMs: number }[]) if (sp.id === 'u2050.Power_LeanDraw') sp.reloadMs = 1000; // the real cooldown is 5 minutes
  const card = entries(files, 'objects').find((o) => o.id === 'u2050.Core')!.components!.find((c) => c.type === 'power.nullCard')!; // the first nullCard on the Core is Lean Draw
  card.type = 'power.finalNotice';
  card.config = { specialPower: 'u2050.Power_LeanDraw', startsPaused: false, scriptedSpecialPowerOnly: false, seconds: 15 };
  entries(files, 'commands').find((c) => c.id === 'u2050.Cmd_PowerLeanDraw')!.options!.push('needTargetOwnObject:u2050.Writ');
};

function scene(marked = true) {
  const w = ndWorld(1, edit(marked));
  const core = w.make('u2050.Core', ND, 100, 100);
  w.make('u2050.CommandBunker', FOE, 2800, 2800);
  const writ = w.make('u2050.Writ', ND, 600, 600);
  w.run(2);
  return { w, core, writ };
}
const press = (w: NdWorld, core: SimObject, target: SimObject): void => {
  w.world.enqueue({ type: 'purchaseScience', player: ND, science: 'u2050.Science_Card_Standard_R2_LeanDraw' });
  w.run(2);
  w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: 'u2050.Power_LeanDraw', target: target.id });
  w.run(1);
};
const hp = (o: SimObject): number => o.slots.body!.health;
const shot = (victim: SimObject, over: Partial<{ damageType: string; weapon: string | null; laidBy: number; amount: number }> = {}) =>
  makeDamageInfo({ source: null, sourcePlayer: FOE, damageType: over.damageType ?? 'armorPiercing', amount: over.amount ?? 100, weapon: over.weapon === undefined ? 'u2050.TestGun' : over.weapon, ...(over.laidBy === undefined ? {} : { laidBy: over.laidBy }) });
/** Whether an enemy gun could choose the object as a target. */
const targetable = (w: NdWorld, gun: SimObject, victim: SimObject): boolean => gun.slots.weapons!.chooseFor({ kind: 'object', id: victim.id }) !== null;

describe('Final Notice: targeting and damage', () => {
  it('without a notice the object is an ordinary target and takes damage', () => {
    const { w, writ } = scene();
    const gun = w.make('u2050.Lancer', FOE, 700, 600);
    expect(noticeRuns(writ)).toBe(false);
    expect(targetable(w, gun, writ)).toBe(true);
    const before = hp(writ);
    writ.slots.body!.attemptDamage(shot(writ));
    expect(hp(writ)).toBeLessThan(before);
  });

  it('while it runs: never chosen as a target, no weapon or field damage (splash is a weapon hit), healing and weaponless unresistable pass; on the end tick it is ordinary again', () => {
    const { w, core, writ } = scene();
    const gun = w.make('u2050.Lancer', FOE, 700, 600);
    press(w, core, writ);
    const launched = w.world.tick;
    expect(noticeRuns(writ)).toBe(true);
    expect(targetable(w, gun, writ)).toBe(false);
    const full = hp(writ);
    writ.slots.body!.attemptDamage(shot(writ));
    writ.slots.body!.attemptDamage(shot(writ, { weapon: 'u2050.TestShell', damageType: 'explosion' })); // the splash of a shell aimed next to it
    writ.slots.body!.attemptDamage(shot(writ, { weapon: null, laidBy: FOE })); // a field laid by the enemy
    writ.slots.body!.attemptDamage(shot(writ, { weapon: 'u2050.TestShell', damageType: 'unresistable' })); // an unresistable weapon (the Thermite Charge, corrosive machines) is still a weapon
    expect(hp(writ)).toBe(full);
    writ.slots.body!.attemptDamage(shot(writ, { damageType: 'unresistable', weapon: null, amount: 50 }));
    expect(hp(writ)).toBe(full - 50);
    writ.slots.body!.attemptDamage(makeDamageInfo({ source: null, sourcePlayer: null, damageType: 'healing', amount: 20, weapon: null }));
    expect(hp(writ)).toBe(full - 30);
    // 15 s = 450 ticks from the launch: still covered one tick before, ordinary on the end tick
    while (w.world.tick < launched + 449) w.run(1);
    expect(noticeRuns(writ)).toBe(true);
    expect(targetable(w, gun, writ)).toBe(false);
    w.run(1);
    expect(noticeRuns(writ)).toBe(false);
    expect(targetable(w, gun, writ)).toBe(true);
    const at = hp(writ);
    writ.slots.body!.attemptDamage(shot(writ));
    expect(hp(writ)).toBeLessThan(at);
  });

  it('an enemy that is already shooting it hits it with no notice and stops hitting it under one', () => {
    const run = (notice: boolean): number => {
      const { w, core, writ } = scene();
      const gun = w.make('u2050.Lancer', FOE, 640, 600);
      if (notice) press(w, core, writ);
      w.world.enqueue({ type: 'attackObject', player: FOE, objects: [gun.id], target: writ.id });
      const before = hp(writ);
      w.run(150);
      return before - hp(writ);
    };
    expect(run(false)).toBeGreaterThan(0);
    expect(run(true)).toBe(0);
  });

  it('the launch refuses an object that is not a marked Decree, the enemy\'s, and a dead one, and spends nothing', () => {
    const { w, core } = scene();
    const mandate = w.make('u2050.Mandate', ND, 700, 700);
    const foeWrit = w.make('u2050.Writ', FOE, 800, 800);
    w.world.enqueue({ type: 'purchaseScience', player: ND, science: 'u2050.Science_Card_Standard_R2_LeanDraw' });
    w.run(2);
    for (const t of [mandate, foeWrit]) {
      w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: 'u2050.Power_LeanDraw', target: t.id });
      const ev = w.run(1);
      expect(ev.some((e) => e.type === 'specialPowerFired'), `${t.template.id} of ${t.owner}`).toBe(false);
      expect(noticeRuns(t)).toBe(false);
    }
  });

  it('an unmarked Writ (no finalNotice component) is refused by the component even if the button allowed it', () => {
    const { w, core, writ } = scene(false);
    w.world.enqueue({ type: 'purchaseScience', player: ND, science: 'u2050.Science_Card_Standard_R2_LeanDraw' });
    w.run(2);
    w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: 'u2050.Power_LeanDraw', target: writ.id });
    const ev = w.run(1);
    expect(ev.some((e) => e.type === 'specialPowerFired')).toBe(false);
    expect(noticeRuns(writ)).toBe(false);
  });

  it('a launch while it runs keeps the later end', () => {
    const { w, core, writ } = scene();
    press(w, core, writ);
    const first = w.world.tick;
    w.run(200);
    w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: 'u2050.Power_LeanDraw', target: writ.id });
    w.run(1);
    const second = w.world.tick;
    while (w.world.tick < first + 460) w.run(1); // past the first end, inside the second
    expect(noticeRuns(writ)).toBe(true);
    while (w.world.tick < second + 449) w.run(1);
    expect(noticeRuns(writ)).toBe(true);
    w.run(1);
    expect(noticeRuns(writ)).toBe(false);
  });

  it('the notice goes to the hash only while it runs and is gone from it after; a save in the middle reloads to the same hash, which stays the same through the end', () => {
    const { w, core, writ } = scene();
    const cold = w.world.hash();
    press(w, core, writ);
    expect(w.world.hash()).not.toBe(cold);
    w.run(100);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = ndWorld(1, edit(true));
    b.world.restore(saved as never);
    const writB = b.world.get(writ.id)!;
    expect(b.world.hash()).toBe(w.world.hash());
    expect(noticeRuns(writB)).toBe(true);
    for (let i = 0; i < 400; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash(), `tick ${w.world.tick}`).toBe(w.world.hash());
    }
    expect(noticeRuns(writB)).toBe(false);
    expect(noticeRuns(writ)).toBe(false);
  });
});

describe('Final Notice: walking through', () => {
  /** A Writ sent along y 600 from x 600 to x 900 (about 350 ticks at its speed, inside the 450 of the notice) through a column of idle units standing across its path, 20 apart in y from 440 to 760, at x 760. */
  function walk(notice: boolean, owner: number) {
    const { w, core, writ } = scene();
    const column: SimObject[] = [];
    for (let y = 440; y <= 760; y += 20) column.push(w.make('u2050.Mandate', owner, 760, y));
    w.run(2);
    const start = column.map((o) => ({ x: o.pos.x, y: o.pos.y }));
    if (notice) press(w, core, writ);
    w.world.enqueue({ type: 'move', player: ND, objects: [writ.id], to: { x: 900, y: 600 } });
    let nearest = Infinity;
    let wedged = -1;
    for (let i = 0; i < 400; i++) {
      w.run(1);
      for (const o of column) nearest = Math.min(nearest, Math.hypot(o.pos.x - writ.pos.x, o.pos.y - writ.pos.y));
      if (writ.pos.x > 880) { wedged = i; break; }
    }
    const moved = column.filter((o, i) => Math.hypot(o.pos.x - start[i]!.x, o.pos.y - start[i]!.y) > 0.5).length;
    return { writ, nearest, moved, arrivedAt: wedged };
  }

  it('through a column of its own side: it crosses it in a straight line, no one steps aside, and without the notice it cannot', () => {
    const noticed = walk(true, ND);
    expect(noticed.arrivedAt).toBeGreaterThan(0);
    expect(noticed.nearest).toBeLessThan(5);
    expect(noticed.moved).toBe(0);
    const plain = walk(false, ND);
    expect(plain.nearest).toBeGreaterThan(5);
  });

  it('through a column of the enemy\'s units too', () => {
    const noticed = walk(true, FOE);
    expect(noticed.arrivedAt).toBeGreaterThan(0);
    expect(noticed.nearest).toBeLessThan(5);
    const plain = walk(false, FOE);
    expect(plain.nearest).toBeGreaterThan(5);
  });

  it('a building still stands in its way', () => {
    const { w, core, writ } = scene();
    const walls: SimObject[] = [];
    for (let y = 300; y <= 900; y += 60) walls.push(w.make('u2050.Reactor', ND, 760, y));
    w.run(2);
    press(w, core, writ);
    w.world.enqueue({ type: 'move', player: ND, objects: [writ.id], to: { x: 900, y: 600 } });
    let inside = 0;
    let maxY = 0;
    for (let i = 0; i < 400; i++) {
      w.run(1);
      if (writ.pos.x > 740 && writ.pos.x < 780 && writ.pos.y >= 300 && writ.pos.y <= 900) inside++; // within the line of Reactors
      maxY = Math.max(maxY, writ.pos.y);
    }
    expect(walls.length).toBe(11);
    expect(inside, 'ticks spent in the line of Reactors').toBe(0);
    expect(maxY, 'it went round the end of the line (y 900) instead').toBeGreaterThan(900);
    expect(noticeRuns(writ)).toBe(true);
  });
});
