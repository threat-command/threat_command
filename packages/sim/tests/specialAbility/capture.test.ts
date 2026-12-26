// specialAbility: the infantry capture (docs/components/special-ability.md). Values are the Ranger's own from the INI (StartAbilityRange 5, UnpackTime 3000 = 90 ticks,
// PreparationTime 20000 = 600 ticks, PackTime 2000 = 60 ticks, AwardXPForTriggering 15), typed by hand into the fixture; the expected ticks are written out here.
import { describe, expect, it } from 'vitest';
import { angleDiff } from '../../src';
import { cWorld } from '../fixtures/m6bCWorld';

const UNPACK = 90;
const PREP = 600;
const PACK = 60;

function setup() {
  const w = cWorld();
  const cap = w.spawn('fxc.Capturer', 1, 400, 400);
  // The building's bounding circle is 35.36 (a 25 x 25 box); the Ranger's is 4. Standing 41 from the centre puts the circles 1.6 apart: inside the start range of 5.
  const bld = w.spawn('fxc.Building', 0, 441, 400);
  return { w, cap, bld };
}

describe('infantry capture', () => {
  it('flips the owner exactly 1 + unpack + prepare ticks after the order, not before', () => {
    const { w, cap, bld } = setup();
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [cap.id], power: 'fxc.PowerCapture', target: bld.id });
    w.step(1); // the order is taken in this step
    const order = w.world.tick;
    // the module wakes the tick after the order and starts unpacking; the unpack ends UNPACK ticks later and the preparation starts in that same update
    const triggerTick = order + 1 + UNPACK + PREP;
    w.until(() => w.world.tick >= triggerTick - 1, 5000);
    expect(w.world.tick).toBe(triggerTick - 1);
    expect(bld.owner).toBe(0);
    w.step(1);
    expect(w.world.tick).toBe(triggerTick);
    expect(bld.owner).toBe(1);
  });

  it('turns to face the building at its locomotor turn rate (no snap), and is facing it by the time it prepares', () => {
    const { w, cap, bld } = setup();
    cap.yaw = Math.PI; // looking away from the building, which lies due east (bearing 0)
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [cap.id], power: 'fxc.PowerCapture', target: bld.id });
    w.step(3);
    expect(Math.abs(angleDiff(cap.yaw, 0))).toBeGreaterThan(0.5); // a few ticks in, still turning: the heading was not set instantly
    w.step(UNPACK);
    expect(Math.abs(angleDiff(cap.yaw, 0))).toBeLessThanOrEqual(0.035); // facing it while the capture runs
    w.step(PREP / 2);
    expect(Math.abs(angleDiff(cap.yaw, 0))).toBeLessThanOrEqual(0.035);
  });

  it('awards its experience as skill points when it triggers, and reports the power fired once', () => {
    const { w, cap, bld } = setup();
    const before = w.world.players[1]?.skillPoints ?? 0;
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [cap.id], power: 'fxc.PowerCapture', target: bld.id });
    const events = w.step(1 + 1 + UNPACK + PREP + 2);
    expect(events.filter((e) => e.type === 'specialPowerFired').length).toBe(1);
    expect((w.world.players[1]?.skillPoints ?? 0) - before).toBe(15);
    expect(events.filter((e) => e.type === 'ownerChanged' && e.id === bld.id).length).toBe(1);
  });

  it('keeps resetting the power\'s recharge while it prepares (infantry capture only): ready 3 ticks (100 ms) after the last preparation tick', () => {
    const { w, cap, bld } = setup();
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [cap.id], power: 'fxc.PowerCapture', target: bld.id });
    w.step(1);
    const order = w.world.tick;
    const triggerTick = order + 1 + UNPACK + PREP;
    w.until(() => w.world.tick === triggerTick - 1, 5000);
    const slot = w.world.powers.slotsOf(cap)[0]!;
    expect(slot.isReady()).toBe(false);
    expect(slot.readyTick()).toBe(triggerTick - 1 + 3); // the last continuePreparation was in the update of tick trigger - 1
    expect(cap.slots.ai?.lastCommandSource()).toBe('ai');
    w.step(PACK + 2);
    expect(slot.isReady()).toBe(true);
  });

  it('a new player order during the preparation stops it: the building stays', () => {
    const { w, cap, bld } = setup();
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [cap.id], power: 'fxc.PowerCapture', target: bld.id });
    w.step(1 + 1 + UNPACK + 100);
    w.world.enqueue({ type: 'stop', player: 1, objects: [cap.id] });
    w.step(PREP + 50);
    expect(bld.owner).toBe(0);
    expect(w.world.players[1]?.skillPoints ?? 0).toBe(0);
  });

  // EA idles the unit once its ability is over or abandoned (SpecialAbilityUpdate.cpp:335, :1834), in every game. A parked Stalker never yielded to its own Tote (FI-7, sim seed 3).
  const order = (w: ReturnType<typeof cWorld>, cap: { id: number }, bld: { id: number }) =>
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [cap.id], power: 'fxc.PowerCapture', target: bld.id });

  it('a 2050 capturer is idle once the capture is over and packed up', () => {
    const w = cWorld();
    const cap = w.spawn('u2050.FxcCapturer', 1, 400, 400);
    const bld = w.spawn('fxc.Building', 0, 441, 400);
    order(w, cap, bld);
    w.step(1 + 1 + UNPACK + PREP + PACK + 5);
    expect(bld.owner).toBe(1);
    expect(cap.slots.ai?.stateName()).toBe('idle');
    expect(cap.slots.ai?.isIdle()).toBe(true);
  });

  it('a 2050 capturer is idle when the capture is abandoned because an ally took the building first', () => {
    const w = cWorld();
    const cap = w.spawn('u2050.FxcCapturer', 1, 400, 400);
    const bld = w.spawn('fxc.Building', 0, 441, 400);
    order(w, cap, bld);
    w.step(1 + 1 + UNPACK + 50);
    w.world.changeOwner(bld, 3, 'script');
    w.step(PREP);
    expect(bld.owner).toBe(3);
    expect(cap.slots.ai?.stateName()).toBe('idle');
  });

  it('a Zero Hour capturer is idle once the capture is over and packed up, as in EA', () => {
    const { w, cap, bld } = setup();
    order(w, cap, bld);
    w.step(1 + 1 + UNPACK + PREP + PACK + 5);
    expect(bld.owner).toBe(1);
    expect(cap.slots.ai?.stateName()).toBe('idle');
    expect(cap.slots.ai?.isIdle()).toBe(true);
  });

  it('a Zero Hour capturer is idle when the capture is abandoned because an ally took the building first', () => {
    const { w, cap, bld } = setup();
    order(w, cap, bld);
    w.step(1 + 1 + UNPACK + 50);
    w.world.changeOwner(bld, 3, 'script');
    w.step(PREP);
    expect(bld.owner).toBe(3);
    expect(cap.slots.ai?.stateName()).toBe('idle');
  });

  it('an ally taking the building during the preparation ends it', () => {
    const { w, cap, bld } = setup();
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [cap.id], power: 'fxc.PowerCapture', target: bld.id });
    w.step(1 + 1 + UNPACK + 50);
    w.world.changeOwner(bld, 3, 'script'); // player 3 is player 1's ally
    w.step(PREP);
    expect(bld.owner).toBe(3); // not re-captured by us
  });

  it('walks to the building first when it starts out of range', () => {
    const w = cWorld();
    const cap = w.spawn('fxc.Capturer', 1, 300, 400);
    const bld = w.spawn('fxc.Building', 0, 441, 400);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [cap.id], power: 'fxc.PowerCapture', target: bld.id });
    w.step(5);
    expect(cap.pos.x).toBeGreaterThan(300);
    const t = w.until(() => bld.owner === 1, 3000);
    expect(bld.owner).toBe(1);
    expect(t).toBeGreaterThan(1 + 1 + UNPACK + PREP + 50);
  });
});
