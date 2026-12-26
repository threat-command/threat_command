// The power modules (EA OCLSpecialPower.cpp, CashHackSpecialPower.cpp, SpyVisionSpecialPower.cpp, CleanupAreaPower.cpp, SpecialAbility.cpp, SpecialPowerCreate.cpp,
// SpecialPowerModule::createViewObject; docs/components/special-powers.md). The fixture: tests/fixtures/m6bA.ts (`fxa.*`).
import { describe, expect, it } from 'vitest';
import type { Component, SimEvent, SimObject } from '../../src';
import { addSpecialPowerUpdate, findAmountToSteal, findPowerOcl } from '../../src';
import { withViewObject } from '../fixtures/m6bA';
import { m6bAWorld } from '../fixtures/m6bAWorld';

/** Gives the object a plain component standing in for another work package's module (a duck-typed one the power module looks up by type). */
function attach(obj: SimObject, c: Partial<Component> & { type: string }): void {
  (obj.components as Component[]).push({ key: `stub.${c.type}`, writeHash() {}, ...c } as Component);
}

describe('power.spawn', () => {
  function strike(sciences: string[]) {
    const w = m6bAWorld({ sciences, rank: 3 });
    const a = w.spawn('fxa.StrikeCenter', 1, 200, 200);
    const b = w.spawn('fxa.StrikeCenter', 1, 400, 200);
    return { w, a, b };
  }
  const fireFrom = (w: ReturnType<typeof m6bAWorld>, id: number): void => {
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [id], power: 'fxa.PowerStrike', pos: { x: 1000, y: 1000 } });
    w.step(1);
  };
  const bombs = (events: readonly SimEvent[]): number => events.filter((e) => e.type === 'objectCreated' && e.template === 'fxa.Bomb').length;

  it('shares one timer between two centres: firing from one makes both ready only 3,600 ticks later', () => {
    const { w, a, b } = strike(['fxa.SciStrike']);
    const slotA = w.world.powers.slotsOf(a)[0]!;
    const slotB = w.world.powers.slotsOf(b)[0]!;
    expect(slotA.isReady()).toBe(true);
    expect(slotB.isReady()).toBe(true);
    fireFrom(w, a.id);
    const F = w.world.tick;
    expect(slotA.isReady()).toBe(false);
    expect(slotB.isReady()).toBe(false);
    expect(w.world.powers.sharedReadyTick(1, 'fxa.PowerStrike')).toBe(F + 3600);
    w.step(3599);
    expect(slotB.isReady()).toBe(false);
    w.step(1);
    expect(slotA.isReady()).toBe(true);
    expect(slotB.isReady()).toBe(true);
  });

  it('runs the UpgradeOCL of a science the owner holds (the first listed that it holds), else the default list: 5 bombs against 3', () => {
    const base = strike(['fxa.SciStrike']);
    fireFrom(base.w, base.a.id);
    expect(bombs(base.w.events)).toBe(3);
    const up = strike(['fxa.SciStrike', 'fxa.SciStrike2']);
    fireFrom(up.w, up.a.id);
    expect(bombs(up.w.events)).toBe(5);
  });

  it('findPowerOcl takes the first upgrade whose science is held, not the last', () => {
    const w = m6bAWorld({ sciences: ['fxa.SciHack2', 'fxa.SciHack3'] });
    const cfg = { ocl: 'default', upgradeOcls: [{ science: 'fxa.SciHack3', ocl: 'three' }, { science: 'fxa.SciHack2', ocl: 'two' }] };
    expect(findPowerOcl(w.world, 1, cfg)).toBe('three');
    expect(findPowerOcl(w.world, 2, cfg)).toBe('default');
  });

  it('fires with the event first, then the list: specialPowerFired comes before the aircraft appears', () => {
    const { w, a } = strike(['fxa.SciStrike']);
    fireFrom(w, a.id);
    const kinds = w.events.filter((e) => e.type === 'specialPowerFired' || (e.type === 'objectCreated' && e.template === 'fxa.Bomber')).map((e) => e.type);
    expect(kinds).toEqual(['specialPowerFired', 'objectCreated']);
  });

  it('a refused target (no science) starts nothing and spends nothing', () => {
    const { w, a } = strike([]);
    fireFrom(w, a.id);
    expect(w.events.filter((e) => e.type === 'commandRejected')).toHaveLength(1);
    expect(bombs(w.events)).toBe(0);
    expect(w.world.powers.slotsOf(a)[0]!.isReady()).toBe(true);
  });
});

describe('power.spawn: the view object', () => {
  it('a power with ViewObjectRange and ViewObjectDuration makes an object of the owner at the target for the duration, which clears the shroud there', () => {
    const w = m6bAWorld({ sciences: ['fxa.SciStrike'], extend: withViewObject });
    const a = w.spawn('fxa.StrikeCenter', 1, 200, 200);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [a.id], power: 'fxa.PowerStrike', pos: { x: 1000, y: 1000 } });
    w.step(1);
    const F = w.world.tick;
    const view = w.world.objects().find((o) => o.template.id === 'fxa.SpecialPowerViewObject')!;
    expect(view).toBeDefined();
    expect(view.owner).toBe(1);
    expect(view.pos.x).toBe(1000);
    expect(view.pos.y).toBe(1000);
    // it looks round it for its owner (the template's ShroudClearingRange, 150) while it lives
    const vis = w.world.vision;
    const cx = Math.floor(1000 / vis.cellSize);
    expect(vis.cell(1, cx, cx)).toBe('clear');
    expect(vis.cell(2, cx, cx)).not.toBe('clear');
    // ViewObjectDuration 10000 ms = 300 ticks
    w.step(298);
    expect(w.world.get(view.id)).toBeDefined();
    w.step(2);
    expect(w.world.get(view.id)).toBeUndefined();
    expect(w.world.tick).toBe(F + 300);
  });
});

describe('power.cashHack', () => {
  function hack(sciences: string[], victimMoney = 5000) {
    const w = m6bAWorld({ sciences, rank: 3, players: [
      { index: 1, faction: 'fx.FactionUsa', color: 1, money: 100, rank: 3, sciences, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'fx.FactionChina', color: 2, money: victimMoney },
    ] });
    const centre = w.spawn('fxa.HackCenter', 1, 200, 200);
    const bank = w.spawn('fxa.Bank', 2, 600, 200);
    w.step(91 - w.world.tick); // the power's own countdown is 90 ticks
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [centre.id], power: 'fxa.PowerCashHack', target: bank.id });
    w.step(1);
    return w;
  }
  it.each([
    [[], 1000],
    [['fxa.SciHack2'], 2000],
    [['fxa.SciHack2', 'fxa.SciHack3'], 4000],
  ] as const)('steals MoneyAmount for the science level held: %j takes %i', (sciences, amount) => {
    const w = hack([...sciences]);
    expect(w.world.players[2]!.money).toBe(5000 - amount);
    expect(w.world.players[1]!.money).toBe(100 + amount);
  });
  it('steals only what the victim has', () => {
    const w = hack([], 300);
    expect(w.world.players[2]!.money).toBe(0);
    expect(w.world.players[1]!.money).toBe(400);
  });
  it('findAmountToSteal takes the first listed level the player holds (the INI lists the highest first)', () => {
    const w = m6bAWorld({ sciences: ['fxa.SciHack2', 'fxa.SciHack3'] });
    const cfg = { moneyAmount: 1000, upgradeMoneyAmounts: [{ science: 'fxa.SciHack3', amount: 4000 }, { science: 'fxa.SciHack2', amount: 2000 }] };
    expect(findAmountToSteal(w.world, 1, cfg)).toBe(4000);
    expect(findAmountToSteal(w.world, 2, cfg)).toBe(1000);
  });
});

describe('power.spyVision and power.cleanupArea (the update modules are other packages\'; stand-ins record the call)', () => {
  it('the spy vision lasts BaseDuration plus the bonus for each captured unit inside, capped at MaxDuration', () => {
    const w = m6bAWorld();
    const centre = w.spawn('fxa.SpyCenter', 1, 200, 200);
    const calls: number[] = [];
    attach(centre, { type: 'spyVision', activateSpyVision: (d: number) => calls.push(d) } as Partial<Component> & { type: string });
    const rangers = [0, 1, 2].map((i) => w.spawn('fxa.Ranger', 1, 260 + i * 5, 200));
    for (const r of rangers) centre.slots.contain!.add(r);
    w.step(91 - w.world.tick);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [centre.id], power: 'fxa.PowerSpy' });
    w.step(1);
    // 30,000 ms = 900 ticks + 3 x 10,000 ms = 900 ticks = 1,800 (cap 60,000 ms = 1,800)
    expect(calls).toEqual([1800]);
    // one more would be past the cap: 900 + 4 x 300 = 2,100 -> 1,800
    const more = w.spawn('fxa.Ranger', 1, 280, 200);
    centre.slots.contain!.add(more);
    w.step(91);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [centre.id], power: 'fxa.PowerSpy' });
    w.step(1);
    expect(calls).toEqual([1800, 1800]);
  });

  it('the cleanup gives the object\'s hazard-cleaning update the point and MaxMoveDistanceFromLocation', () => {
    const w = m6bAWorld();
    const medic = w.spawn('fxa.Medic', 1, 200, 200);
    const calls: { pos: { x: number; y: number }; range: number }[] = [];
    attach(medic, { type: 'cleanupHazard', cleanupArea: (pos: { x: number; y: number }, range: number) => calls.push({ pos, range }) } as unknown as Partial<Component> & { type: string });
    w.step(91 - w.world.tick);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [medic.id], power: 'fxa.PowerCleanup', pos: { x: 500, y: 600 } });
    w.step(1);
    expect(calls).toEqual([{ pos: { x: 500, y: 600 }, range: 300 }]);
  });
});

describe('power.ability and the update modules a power drives', () => {
  it('offers the target (and who asked) to the first update module that serves the power; a power its update module starts is refused when no module takes it', () => {
    const w = m6bAWorld();
    const tower = w.spawn('fxa.BeamTower', 1, 300, 300);
    // the tower's real update module is the particle cannon; a second module, added before it, that serves the same power and refuses, is skipped over by the facade
    const seen: unknown[] = [];
    addSpecialPowerUpdate(tower, { serves: (p) => p === 'fxa.PowerBeam', passesScienceTest: () => false, initiate: () => { seen.push('science'); return true; } });
    w.step(7201 - w.world.tick);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [tower.id], power: 'fxa.PowerBeam', pos: { x: 1000, y: 1000 } });
    w.step(1);
    // the module that does not pass the science test was not asked; the cannon took the power
    expect(seen).toEqual([]);
    expect(w.events.filter((e) => e.type === 'specialPowerFired')).toHaveLength(1);
  });
});

describe('onCreate.specialPower', () => {
  it('a structure under construction counts down nothing and shows no public timer until it is finished', () => {
    const w = m6bAWorld();
    const tower = w.world.create('fxa.BeamTower', 1, { x: 300, y: 300, z: 0 }, 0, { underConstruction: true });
    expect(w.world.powers.publicTimers()).toHaveLength(0);
    w.world.completeConstruction(tower, null);
    expect(w.world.powers.publicTimers().map((t) => t.power)).toEqual(['fxa.PowerBeam']);
    // ready 7,200 after it was finished (the countdown of a module that was built under construction starts at activation)
    const slot = w.world.powers.slotsOf(tower)[0]!;
    expect(slot.readyTick()).toBe(w.world.tick + 7200);
  });
});

describe('the public timer list and the science a power needs (EA addSuperweapon)', () => {
  // a shared-synced public-timer power that needs a science, like the China Command Center's Napalm Strike
  const napalm = (r: { specialPowers?: readonly { id: string }[] }): unknown => ({
    ...r,
    specialPowers: (r.specialPowers ?? []).map((p) => (p.id === 'fxa.PowerStrike' ? { ...p, publicTimer: true } : p)),
  });
  const listed = (w: ReturnType<typeof m6bAWorld>): string[] => w.world.powers.publicTimers().map((t) => t.power);

  it('a module made while its owner lacks the science stays off the list, even after the science comes; one made after the science is listed', () => {
    const w = m6bAWorld({ extend: napalm as never });
    w.spawn('fxa.StrikeCenter', 1, 200, 200);
    expect(listed(w)).toEqual([]);
    w.world.services.economy.addScience(1, 'fxa.SciStrike');
    w.step(2);
    expect(listed(w)).toEqual([]); // EA never clears the flag (the comment in addSuperweapon)
    w.spawn('fxa.StrikeCenter', 1, 400, 200);
    expect(listed(w)).toEqual(['fxa.PowerStrike']);
  });

  it('a module whose owner holds the science from the start is listed at once', () => {
    const w = m6bAWorld({ extend: napalm as never, sciences: ['fxa.SciStrike'] });
    w.spawn('fxa.StrikeCenter', 1, 200, 200);
    expect(listed(w)).toEqual(['fxa.PowerStrike']);
  });
});
