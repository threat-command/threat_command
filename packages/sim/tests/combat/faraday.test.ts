// The Static's Faraday field (FI-6b-6, docs/components/aura.md "Status aura"): a status aura sets `faraday` on the owner's vehicles within 150 of a Static, `World.setDisabled` sets no hacked, emp,
// paralyzed or subdued on an object with that status, an Override is refused on anything inside the field, and so is a new Tap on a structure there (solar.io, 2026-11-14). Real 2050 rules, flat map.
import { describe, expect, it } from 'vitest';
import { disabledBit } from '@threat-command/packs/sim';
import type { DisabledType, SimObject } from '../../src';
import { hasStatus, setStatus } from '../../src/core/status';
import { bodyOf } from '../../src/combat/slots';
import { startOverride } from '../../src/combat/override';
import { tapOf } from '../../src/tap';
import { makeWorld } from '../fixtures/core';
import { u2050World } from '../fixtures/u2050';

const KILN = 2;
const ARGENT = 1;
const IMMUNE: DisabledType[] = ['hacked', 'emp', 'paralyzed', 'subdued'];
const NOT_IMMUNE: DisabledType[] = ['underpowered', 'scriptUnderpowered', 'held', 'scriptDisabled'];

const isOn = (o: SimObject, t: DisabledType): boolean => ((o.disabled[0] ?? 0) & (1 << disabledBit(t))) !== 0;

describe('the status aura: faraday on the owner\'s vehicles within 150 of a Static', () => {
  it('a Ram 100 away has it; a Ram 200 away, an enemy Ram beside the Static, the Static itself (a vehicle) and an own Levy do', () => {
    const w = u2050World(1);
    const st = w.make('u2050.Static', KILN, 800, 500);
    const near = w.make('u2050.Ram', KILN, 800, 600);
    const far = w.make('u2050.Ram', KILN, 800, 700);
    const enemy = w.make('u2050.Ram', ARGENT, 840, 500);
    const levy = w.make('u2050.Levy', KILN, 760, 500);
    w.run(7);
    expect(hasStatus(near.status, 'faraday')).toBe(true);
    expect(hasStatus(st.status, 'faraday')).toBe(true);
    expect(hasStatus(far.status, 'faraday')).toBe(false);
    expect(hasStatus(enemy.status, 'faraday')).toBe(false);
    expect(hasStatus(levy.status, 'faraday')).toBe(false); // infantry: the field lists vehicles
  });

  it('the status follows the Static: a Ram that drives out of the 150 loses it, and it clears on every Ram when the Static dies, in the same tick', () => {
    const w = u2050World(1);
    const st = w.make('u2050.Static', KILN, 800, 500);
    const ram = w.make('u2050.Ram', KILN, 800, 600);
    w.run(7);
    expect(hasStatus(ram.status, 'faraday')).toBe(true);
    ram.pos.y = 700;
    w.run(6);
    expect(hasStatus(ram.status, 'faraday')).toBe(false);
    ram.pos.y = 600;
    w.run(6);
    expect(hasStatus(ram.status, 'faraday')).toBe(true);
    bodyOf(st)!.kill(null);
    w.run(1);
    expect(hasStatus(ram.status, 'faraday')).toBe(false);
  });

  it('two Statics of two sides do not clear each other\'s flag (one sweep for the status)', () => {
    const w = u2050World(1);
    w.make('u2050.Static', KILN, 800, 500);
    w.make('u2050.Static', ARGENT, 1600, 500);
    const kilnRam = w.make('u2050.Ram', KILN, 800, 560);
    const argentRam = w.make('u2050.Ram', ARGENT, 1600, 560);
    w.run(12);
    expect(hasStatus(kilnRam.status, 'faraday')).toBe(true);
    expect(hasStatus(argentRam.status, 'faraday')).toBe(true);
  });
});

describe('World.setDisabled on an object with the faraday status', () => {
  it('sets no hacked, emp, paralyzed or subdued, and still sets the brown-out types and held; clearing works', () => {
    const w = u2050World(1);
    w.make('u2050.Static', KILN, 800, 500);
    const ram = w.make('u2050.Ram', KILN, 800, 600);
    w.run(7);
    for (const t of IMMUNE) {
      w.world.setDisabled(ram, t, true);
      expect(isOn(ram, t), t).toBe(false);
    }
    for (const t of NOT_IMMUNE) {
      w.world.setDisabled(ram, t, true);
      expect(isOn(ram, t), t).toBe(true);
    }
    for (const t of NOT_IMMUNE) w.world.setDisabled(ram, t, false);
    expect(ram.disabled[0] ?? 0).toBe(0);
  });

  it('a disable that is already on when the field arrives stays until its own end (only new disables are refused)', () => {
    const w = u2050World(1);
    const ram = w.make('u2050.Ram', KILN, 800, 600);
    w.world.setDisabled(ram, 'emp', true);
    w.make('u2050.Static', KILN, 800, 500);
    w.run(7);
    expect(hasStatus(ram.status, 'faraday')).toBe(true);
    expect(isOn(ram, 'emp')).toBe(true);
    w.world.setDisabled(ram, 'emp', false);
    expect(isOn(ram, 'emp')).toBe(false);
    w.world.setDisabled(ram, 'emp', true);
    expect(isOn(ram, 'emp')).toBe(false);
  });

  it('a Ram outside the field, and an own vehicle of a side that has no Static, take every disable', () => {
    const w = u2050World(1);
    w.make('u2050.Static', KILN, 800, 500);
    const far = w.make('u2050.Ram', KILN, 800, 700);
    const other = w.make('u2050.Ram', ARGENT, 800, 520);
    w.run(7);
    for (const t of IMMUNE) {
      w.world.setDisabled(far, t, true);
      w.world.setDisabled(other, t, true);
      expect(isOn(far, t), `far ${t}`).toBe(true);
      expect(isOn(other, t), `other ${t}`).toBe(true);
    }
  });
});

describe('the gate: the status is the only thing that gives the immunity', () => {
  it('an object that never had the status (every Zero Hour object) takes all four disables; the same object with the status set by hand takes none', () => {
    const world = makeWorld({ templates: [{ id: 't', components: [] }] });
    const o = world.create('t', 1, { x: 10, y: 10, z: 0 }, 0);
    for (const t of IMMUNE) {
      world.setDisabled(o, t, true);
      expect(isOn(o, t), `plain ${t}`).toBe(true);
      world.setDisabled(o, t, false);
    }
    setStatus(o.status, 'faraday');
    for (const t of IMMUNE) {
      world.setDisabled(o, t, true);
      expect(isOn(o, t), `faraday ${t}`).toBe(false);
    }
  });
});

describe('Override and Tap inside the field', () => {
  it('startOverride (the Wraith\'s and the Jack\'s shared turn) is refused on a Blockhouse and on a Ram inside the field, and goes through outside it', () => {
    const w = u2050World(1);
    w.make('u2050.Static', KILN, 800, 500);
    const bhIn = w.make('u2050.Blockhouse', KILN, 800, 620);
    const ramIn = w.make('u2050.Ram', KILN, 740, 500);
    const bhOut = w.make('u2050.Blockhouse', KILN, 800, 900);
    w.run(7);
    expect(startOverride(w.world, bhIn, ARGENT, 100)).toBe(false);
    expect(startOverride(w.world, ramIn, ARGENT, 100)).toBe(false);
    expect(bhIn.owner).toBe(KILN);
    expect(ramIn.owner).toBe(KILN);
    expect(startOverride(w.world, bhOut, ARGENT, 100)).toBe(true);
    expect(bhOut.owner).toBe(ARGENT);
  });

  it('a Cipher\'s Tap is refused on a Furnace inside the field (before the order and at the contact) and accepted on one outside', () => {
    const w = u2050World(1);
    const furnaceOut = w.make('u2050.FusionFurnace', KILN, 800, 1000);
    const furnaceIn = w.make('u2050.FusionFurnace', KILN, 800, 560);
    const cipher = w.make('u2050.Cipher', ARGENT, 400, 560);
    const tap = tapOf(cipher)!;
    w.run(2);
    expect(tap.refusal(furnaceIn)).toBeNull(); // no Static yet
    w.make('u2050.Static', KILN, 860, 600);
    w.run(2);
    expect(tap.refusal(furnaceIn)).toBe('invalidTarget');
    expect(tap.refusal(furnaceOut)).toBeNull();
  });
});
