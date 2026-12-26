// A disabled aura node projects nothing (EMP, Blackout, Contagion, Trojan, an unpowered building: any disabled flag). Real 2050 rules, flat map. Covers the Mesh (Command Hub), the jam (Hush) and the
// Faraday field (Static). Each case is checked twice: with the disabled node alone (its own update is skipped while it is disabled, so only the disable edge can clear its flags) and with a second
// live node of the same condition elsewhere (whose sweep runs and must not count the disabled one).
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { hasStatus } from '../../src/core/status';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

const has = (o: SimObject, cond: string): boolean => (weaponsOf(o)?.bonusConditions() ?? []).includes(cond);

describe('a disabled Command Hub projects no Mesh', () => {
  it('EMP on the only Hub clears the Mesh on a Longbow beside it, and lifting the EMP brings it back', () => {
    const w = u2050World(1);
    const hub = w.make('u2050.CommandHub', ARGENT, 600, 500);
    const longbow = w.make('u2050.Longbow', ARGENT, 600, 620);
    w.run(7);
    expect(has(longbow, 'mesh')).toBe(true);
    w.world.setDisabled(hub, 'emp', true);
    w.run(12);
    expect(has(longbow, 'mesh')).toBe(false);
    w.world.setDisabled(hub, 'emp', false);
    w.run(12);
    expect(has(longbow, 'mesh')).toBe(true);
  });

  it('a second, live Hub elsewhere keeps sweeping, and the disabled Hub still does not hold the Mesh on its Longbow', () => {
    const w = u2050World(1);
    const hub = w.make('u2050.CommandHub', ARGENT, 600, 500);
    w.make('u2050.CommandHub', ARGENT, 2400, 2400);
    const longbow = w.make('u2050.Longbow', ARGENT, 600, 620);
    w.run(7);
    expect(has(longbow, 'mesh')).toBe(true);
    w.world.setDisabled(hub, 'emp', true);
    w.run(12);
    expect(has(longbow, 'mesh')).toBe(false);
  });

  it('a Relay Pylon joined to the network only through a disabled Hub is out of it, and so is the Mesh it projects', () => {
    const w = u2050World(1);
    const hub = w.make('u2050.CommandHub', ARGENT, 600, 500);
    w.make('u2050.CommandHub', ARGENT, 2400, 2400); // keeps a sweep running
    w.make('u2050.RelayPylon', ARGENT, 600, 700);
    const longbow = w.make('u2050.Longbow', ARGENT, 600, 780); // inside the Pylon's radius, outside the Hub's
    w.run(7);
    expect(has(longbow, 'mesh')).toBe(true);
    w.world.setDisabled(hub, 'emp', true);
    w.run(12);
    expect(has(longbow, 'mesh')).toBe(false);
  });
});

describe('a disabled Hush jams nothing', () => {
  it('Blackout on the only Hush un-jams the enemy Blockhouse, and it jams again once the Hush is back', () => {
    const w = u2050World(1);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    const bh = w.make('u2050.Blockhouse', KILN, 800, 650);
    w.run(7);
    expect(has(bh, 'jammed')).toBe(true);
    w.world.setDisabled(hush, 'underpowered', true);
    w.run(12);
    expect(has(bh, 'jammed')).toBe(false);
    w.world.setDisabled(hush, 'underpowered', false);
    w.run(12);
    expect(has(bh, 'jammed')).toBe(true);
  });

  it('with a second live Hush elsewhere sweeping, the disabled one still does not hold its jam', () => {
    const w = u2050World(1);
    const hush = w.make('u2050.Hush', ARGENT, 800, 500);
    w.make('u2050.Hush', ARGENT, 2400, 2400);
    const bh = w.make('u2050.Blockhouse', KILN, 800, 650);
    w.run(7);
    expect(has(bh, 'jammed')).toBe(true);
    w.world.setDisabled(hush, 'emp', true);
    w.run(12);
    expect(has(bh, 'jammed')).toBe(false);
  });
});

describe('a disabled Static projects no Faraday field', () => {
  it('the Ram beside the only Static loses the status when the Static is disabled, and has it again when it is back', () => {
    const w = u2050World(1);
    const st = w.make('u2050.Static', KILN, 800, 500);
    const ram = w.make('u2050.Ram', KILN, 800, 600);
    w.run(7);
    expect(hasStatus(ram.status, 'faraday')).toBe(true);
    w.world.setDisabled(st, 'underpowered', true);
    w.run(12);
    expect(hasStatus(ram.status, 'faraday')).toBe(false);
    w.world.setDisabled(st, 'underpowered', false);
    w.run(12);
    expect(hasStatus(ram.status, 'faraday')).toBe(true);
  });

  it('with a second live Static elsewhere sweeping, the disabled one still does not hold the field', () => {
    const w = u2050World(1);
    const st = w.make('u2050.Static', KILN, 800, 500);
    w.make('u2050.Static', KILN, 2400, 2400);
    const ram = w.make('u2050.Ram', KILN, 800, 600);
    w.run(7);
    expect(hasStatus(ram.status, 'faraday')).toBe(true);
    w.world.setDisabled(st, 'underpowered', true);
    w.run(12);
    expect(hasStatus(ram.status, 'faraday')).toBe(false);
  });
});
