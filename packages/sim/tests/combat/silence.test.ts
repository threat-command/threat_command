// The Argent Hush pulse (docs/components/silence.md, combat/silence.ts): what it reaches, how long it lasts, what it stops (a unit ability's start, and an aura the object is the source of)
// and what it leaves alone (weapons, the player's own powers, own units), and a save taken in the middle of a silence. Real 2050 rules, flat map.
import { describe, expect, it } from 'vitest';
import type { CommandDef, SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { silencesOf } from '../../src/combat/silence';
import { upkeepOf } from '../../src/upkeep';
import { buttonStatus, powerButton } from '../../src/commands/availability';
import { weaponsOf } from '../../src/combat/slots';
import type { PlayerSetup } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const PULSE = 'u2050.Ability_HushPulse';
const FLASHOVER = 'u2050.Ability_VesperFlashover';
const ARGENT = 1;
const KILN = 2;
const silenced = (o: SimObject): boolean => hasStatus(o.status, 'silenced');
const faraday = (o: SimObject): boolean => hasStatus(o.status, 'faraday');
const jammed = (o: SimObject): boolean => (weaponsOf(o)?.bonusConditions() ?? []).includes('jammed');

/** Makes the Hush's pulse ready now, enqueues a press of it and runs two ticks. */
function press(w: U2050World, hush: SimObject): void {
  for (const s of w.world.powers.slotsOf(hush)) if (s.def.id === PULSE) (s as unknown as { setReadyTick(t: number): void }).setReadyTick(w.world.tick);
  w.world.enqueue({ type: 'specialPower', player: hush.owner, objects: [hush.id], power: PULSE } as never);
  w.run(2);
}

describe('the pulse reaches enemy objects within its radius, and nothing else', () => {
  it('silences the enemy Static and Vesper within 200 of the Hush, not the enemy Ram 220 away, a far Static, or an own unit', () => {
    const w = u2050World(3);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const st = w.make('u2050.Static', KILN, 800, 650);
    const vesper = w.make('u2050.Vesper', KILN, 900, 640);
    const ram = w.make('u2050.Ram', KILN, 800, 720);
    const far = w.make('u2050.Static', KILN, 2000, 2000);
    const own = w.make('u2050.Sabre', ARGENT, 800, 520);
    w.run(2);
    press(w, hush);
    expect(silenced(st)).toBe(true);
    expect(silenced(vesper)).toBe(true);
    expect(silenced(ram), 'the Ram is 220 from the Hush').toBe(false);
    expect(silenced(far)).toBe(false);
    expect(silenced(own), 'an own unit is never silenced').toBe(false);
    expect(silenced(hush)).toBe(false);
    expect(w.events.filter((e) => e.type === 'specialPowerFired' && 'source' in e && e.source === hush.id)).toHaveLength(1);
  });

  it('does not silence an ALLIED unit in reach, while an enemy beside it is silenced', () => {
    const players: PlayerSetup[] = [
      { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 0, relations: [{ with: 2, relation: 'allies' }, { with: 3, relation: 'enemies' }] },
      { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 0, relations: [{ with: 1, relation: 'allies' }, { with: 3, relation: 'enemies' }] },
      { index: 3, faction: 'u2050.FactionFray', color: 3, money: 0, relations: [{ with: 1, relation: 'enemies' }, { with: 2, relation: 'enemies' }] },
    ];
    const w = u2050World(3, undefined, 300, undefined, players);
    expect(w.world.relationship(ARGENT, KILN), 'the setup makes Kiln an ally of Argent').toBe('allies');
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const ally = w.make('u2050.Static', KILN, 800, 600);
    const foe = w.make('u2050.Static', 3, 800, 620);
    w.run(2);
    press(w, hush);
    expect(silenced(foe), 'the enemy Static, 120 away, is silenced').toBe(true);
    expect(silenced(ally), 'the allied Static, 100 away, is not').toBe(false);
  });
});

describe('the silence lasts 5 seconds, then the object is free again', () => {
  it('is on for exactly 150 ticks from the press, and the Static\'s field returns to the Ram the tick it ends', () => {
    const w = u2050World(3);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const st = w.make('u2050.Static', KILN, 800, 650);
    const ram = w.make('u2050.Ram', KILN, 800, 720);
    w.run(7);
    expect(faraday(ram)).toBe(true);
    for (const s of w.world.powers.slotsOf(hush)) if (s.def.id === PULSE) (s as unknown as { setReadyTick(t: number): void }).setReadyTick(w.world.tick);
    w.world.enqueue({ type: 'specialPower', player: hush.owner, objects: [hush.id], power: PULSE } as never);
    w.run(1);
    // the press lands in the first step: the Static is silenced from the tick it lands on, for 150 ticks
    expect(silenced(st)).toBe(true);
    const landed = w.world.tick;
    expect(faraday(ram), 'the Static is silenced, so the Ram loses its field at once').toBe(false);
    while (silenced(st) && w.world.tick - landed < 400) w.run(1);
    expect(w.world.tick - landed, 'the silence ends 5 seconds (150 ticks) after it lands').toBe(150);
    expect(silencesOf(w.world)?.size).toBe(0);
    expect(faraday(ram), 'the field is back on the tick the silence ends').toBe(true);
  });
});

describe('what a silence stops', () => {
  it('a silenced Vesper cannot start its Flashover (the button reads sourceDisabled) and can again once the silence is over', () => {
    const w = u2050World(3);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const vesper = w.make('u2050.Vesper', KILN, 900, 640);
    w.run(2);
    press(w, hush);
    const flash = powerButton(w.world, vesper, FLASHOVER) as CommandDef;
    for (const s of w.world.powers.slotsOf(vesper)) if (s.def.id === FLASHOVER) (s as unknown as { setReadyTick(t: number): void }).setReadyTick(w.world.tick);
    expect(buttonStatus(w.world, vesper, flash)).toEqual({ state: 'restricted', reason: 'sourceDisabled' });
    w.run(150);
    expect(silenced(vesper)).toBe(false);
    expect(buttonStatus(w.world, vesper, flash).state).toBe('active');
  });

  it('what is not a unit ability stays active: a Guard order, and a player power of a building (not an Ability_)', () => {
    const w = u2050World(3);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const vesper = w.make('u2050.Vesper', KILN, 900, 640);
    w.run(2);
    press(w, hush);
    expect(silenced(vesper)).toBe(true);
    const guard = w.world.content.commands.get('u2050.Cmd_Guard') as CommandDef;
    expect(buttonStatus(w.world, vesper, guard).state).toBe('active');
    const playerPower = { ...(powerButton(w.world, vesper, FLASHOVER) as CommandDef), specialPower: 'u2050.Power_DroneCloud' };
    expect(buttonStatus(w.world, vesper, playerPower).reason, 'a Power_ is the player\'s, so a silence does not refuse it').not.toBe('sourceDisabled');
  });

  it('a silenced Static projects no field, and a silenced Hush jams nothing (the enemy Blockhouse is un-jammed for the silence)', () => {
    const w = u2050World(3);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const enemyHush = w.make('u2050.Hush', KILN, 800, 420);
    const bh = w.make('u2050.Blockhouse', ARGENT, 800, 300);
    w.run(7);
    expect(jammed(bh)).toBe(true);
    press(w, hush);
    expect(silenced(enemyHush)).toBe(true);
    expect(jammed(bh), 'the enemy Hush is silenced, so its jam is off the Argent Blockhouse').toBe(false);
  });
});

describe('a silenced unit still shoots, and a second pulse renews the silence', () => {
  it('a silenced Ram keeps firing its cannon at an Argent Sabre for as long as it is silenced', () => {
    const w = u2050World(3);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const ram = w.make('u2050.Ram', KILN, 800, 640);
    const target = w.make('u2050.Sabre', ARGENT, 800, 700);
    w.run(2);
    press(w, hush);
    expect(silenced(ram)).toBe(true);
    const landed = w.world.tick;
    const fired = w.run(100).filter((e) => e.type === 'weaponFired' && e.source === ram.id);
    expect(silenced(ram), 'still silenced while it shoots').toBe(true);
    expect(fired.length, 'the Ram fired its cannon at the Sabre at least twice while silenced (a shot every 30 ticks from tick 45)').toBeGreaterThanOrEqual(2);
    expect(fired.every((e) => e.type === 'weaponFired' && e.target.kind === 'object' && e.target.id === target.id && e.tick > landed && e.tick <= landed + 100)).toBe(true);
  });

  it('a second pulse while silenced moves the end to 150 ticks from the newer press (it renews, it does not add) and leaves one mark', () => {
    const w = u2050World(3);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const st = w.make('u2050.Static', KILN, 800, 650);
    w.run(2);
    press(w, hush);
    const first = silencesOf(w.world)!.untilByTarget().get(st.id) as number;
    w.run(60);
    expect(silenced(st)).toBe(true);
    press(w, hush); // 62 ticks after the first press landed
    const second = silencesOf(w.world)!.untilByTarget().get(st.id) as number;
    expect(second - first, 'the end moved by the 62 ticks between the presses, not by another 150').toBe(62);
    expect(silencesOf(w.world)?.size, 'one mark for the one object').toBe(1);
    while (w.world.tick < first + 10) w.run(1);
    expect(silenced(st), 'past the first press\'s end it is still silenced').toBe(true);
    while (silenced(st) && w.world.tick < second + 50) w.run(1);
    expect(silenced(st)).toBe(false);
    expect(w.world.tick, 'free again on the tick the newer silence ends').toBe(second);
    expect(silencesOf(w.world)?.size).toBe(0);
  });
});

describe('a save taken in the middle of a silence', () => {
  it('restores with the silence still on, the same hash, and the silence ends on the same tick', () => {
    const w = u2050World(3);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const st = w.make('u2050.Static', KILN, 800, 650);
    const ram = w.make('u2050.Ram', KILN, 800, 720);
    w.run(7);
    press(w, hush);
    w.run(60);
    expect(silenced(st)).toBe(true);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = u2050World(3);
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(w.world.hash());
    const stB = b.world.get(st.id) as SimObject;
    const ramB = b.world.get(ram.id) as SimObject;
    expect(silenced(stB)).toBe(true);
    for (let i = 0; i < 200; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash()).toBe(w.world.hash());
      expect(silenced(stB)).toBe(silenced(st));
      expect(faraday(ramB)).toBe(faraday(ram));
    }
    expect(silenced(st)).toBe(false);
  });
});

describe('a Null Directive aura (the Herald field) is silenced and restored', () => {
  it('a silenced Herald shelters nothing for 5 seconds, and its field is back the tick the silence ends', () => {
    const w = u2050World(3);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const herald = w.make('u2050.Herald', KILN, 800, 650); // 150 from the Hush
    const mite = w.make('u2050.Mite', KILN, 800, 700); // 50 from the Herald, inside its 250 field
    w.run(20);
    const up = upkeepOf(mite)!;
    expect(up.isSheltered, 'the Herald covers the Mite before the pulse').toBe(true);
    for (const s of w.world.powers.slotsOf(hush)) if (s.def.id === PULSE) (s as unknown as { setReadyTick(t: number): void }).setReadyTick(w.world.tick);
    w.world.enqueue({ type: 'specialPower', player: hush.owner, objects: [hush.id], power: PULSE } as never);
    w.run(1);
    expect(silenced(herald)).toBe(true);
    expect(up.isSheltered, 'the silenced Herald projects no field').toBe(false);
    const landed = w.world.tick;
    while (silenced(herald) && w.world.tick - landed < 400) w.run(1);
    expect(w.world.tick - landed, 'the silence ends 150 ticks after it lands').toBe(150);
    expect(up.isSheltered, 'the field is back on the tick the silence ends').toBe(true);
  });
});
