// The Nomad's Resurrect (FI-6c-10, docs/components/resurrect.md) on the real 2050 rules. Expected numbers are written out by hand: a Ram has 415 health (half is 207.5) and costs 630; the channel
// is 5 seconds, 150 ticks; the power is ready 60 s, 1800 ticks, after the Nomad exists.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import type { CommandDef } from '../../src';
import { wreckOf } from '../../src/scrap';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const FRAY = 3;
const KILN = 2;
const POWER = 'u2050.Ability_NomadResurrect';
const READY = 1801;

const wrecks = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
const bonus = (o: SimObject): readonly string[] => (o.slots.weapons as unknown as { bonusConditions(): readonly string[] }).bonusConditions();
const rejects = (g: U2050World): number => g.events.filter((e) => e.type === 'commandRejected').length;
const rams = (g: U2050World, owner: number): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Ram' && o.owner === owner);
const button = (g: U2050World, o: SimObject): CommandDef => powerButton(g.world, o, POWER) as CommandDef;
const verdict = (g: U2050World, o: SimObject, target: SimObject): string | null => powerTargetVerdict(g.world, o.owner, button(g, o), { obj: target.id }, o);

function press(g: U2050World, nomad: SimObject, wreck: SimObject): boolean {
  const before = rejects(g);
  g.world.enqueue({ type: 'specialPower', player: nomad.owner, objects: [nomad.id], power: POWER, target: wreck.id } as never);
  g.run(2);
  return rejects(g) === before;
}

/** A Fray Nomad at (500, 500) and a Kiln Ram that died 60 away, at the tick the power is ready. */
function ready(): { g: U2050World; nomad: SimObject; wreck: SimObject } {
  const g = u2050World(3);
  const nomad = g.make('u2050.Nomad', FRAY, 500, 500);
  const ram = g.make('u2050.Ram', KILN, 560, 500);
  ram.slots.body?.kill();
  g.run(READY);
  return { g, nomad, wreck: wrecks(g)[0] as SimObject };
}

describe('what a wreck remembers is logic state', () => {
  it('the dead template moves the world hash, so a game that loses it diverges from one that keeps it', () => {
    const a = u2050World(1);
    const b = u2050World(1);
    for (const g of [a, b]) g.make('u2050.Ram', KILN, 500, 500).slots.body?.kill();
    a.run(2);
    b.run(2);
    expect(a.world.hash()).toBe(b.world.hash());
    expect(wreckOf(wrecks(a)[0] as SimObject)?.deadTemplate).toBe('u2050.Ram');
    (wreckOf(wrecks(b)[0] as SimObject) as { deadTemplate: string | null }).deadTemplate = null;
    expect(b.world.hash()).not.toBe(a.world.hash());
  });
});

describe('Resurrect', () => {
  it('rebuilds a Kiln Ram wreck as a Fray Ram at half health with the junk status and the junk bonus, after a 5 second channel', () => {
    const { g, nomad, wreck } = ready();
    expect(rams(g, FRAY)).toHaveLength(0);
    expect(verdict(g, nomad, wreck)).toBeNull();
    expect(press(g, nomad, wreck)).toBe(true);
    g.run(100);
    expect(wrecks(g)).toHaveLength(1); // mid-channel the wreck still stands
    g.run(60);
    const ram = rams(g, FRAY)[0] as SimObject;
    expect(ram).toBeDefined();
    expect(wrecks(g)).toHaveLength(0);
    expect(ram.slots.body?.health).toBe(207.5);
    expect([ram.pos.x, ram.pos.y]).toEqual([560, 500]);
    expect(bonus(ram)).toContain('junk');
  });

  it('refuses a structure wreck, a hero or aircraft template, a towed wreck, a wreck with no recorded template and a wreck out of range', () => {
    const { g, nomad, wreck } = ready();
    const depot = g.make('u2050.Depot', KILN, 440, 500);
    depot.slots.body?.kill();
    g.run(2);
    const depotWreck = wrecks(g).find((w) => wreckOf(w)?.deadTemplate === 'u2050.Depot') as SimObject;
    expect(verdict(g, nomad, depotWreck)).toBe('invalidTarget');
    for (const template of ['u2050.Vesper', 'u2050.Shrike']) (wreckOf(wreck) as { deadTemplate: string | null }).deadTemplate = template;
    expect(verdict(g, nomad, wreck)).toBe('invalidTarget'); // the Shrike: an aircraft
    (wreckOf(wreck) as { deadTemplate: string | null }).deadTemplate = 'u2050.Vesper';
    expect(verdict(g, nomad, wreck)).toBe('invalidTarget'); // a hero
    (wreckOf(wreck) as { deadTemplate: string | null }).deadTemplate = null;
    expect(verdict(g, nomad, wreck)).toBe('invalidTarget');
    (wreckOf(wreck) as { deadTemplate: string | null }).deadTemplate = 'u2050.Ram';
    expect(verdict(g, nomad, wreck)).toBeNull();
    (wreckOf(wreck) as { towedBy: number }).towedBy = 99;
    expect(verdict(g, nomad, wreck)).toBe('invalidTarget');
    (wreckOf(wreck) as { towedBy: number }).towedBy = 0;
    wreck.pos.x = 700;
    expect(verdict(g, nomad, wreck)).toBe('invalidTarget');
  });

  it('refuses to resurrect a Caravan wreck into a truck with no structure to unpack', () => {
    const { g, nomad, wreck: ramWreck } = ready();
    const cache = g.make('u2050.Cache', FRAY, 390, 500);
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [cache.id], power: 'u2050.Ability_CachePack' });
    g.run(185);
    const packed = g.world.objects().find((o) => o.template.id === 'u2050.Caravan');
    expect(packed).toBeDefined();
    packed!.slots.body!.kill();
    g.run(2);
    const wreck = wrecks(g).find((o) => wreckOf(o)?.deadTemplate === 'u2050.Caravan');
    expect(wreck).toBeDefined();
    expect(verdict(g, nomad, wreck!)).toBe('invalidTarget');
    expect(press(g, nomad, wreck!)).toBe(false);
    expect(press(g, nomad, ramWreck)).toBe(true);
    g.run(160);
    expect(rams(g, FRAY)).toHaveLength(1);
    expect(g.world.objects().filter((o) => o.template.id === 'u2050.Caravan')).toHaveLength(0);
  });

  it('a disable breaks the channel, spends no reload, and the wreck stays', () => {
    const { g, nomad, wreck } = ready();
    expect(press(g, nomad, wreck)).toBe(true);
    g.run(60);
    g.world.setDisabled(nomad, 'emp' as never, 300);
    g.run(120);
    expect(rams(g, FRAY)).toHaveLength(0);
    expect(wrecks(g)).toHaveLength(1);
    expect(g.events.filter((e) => e.type === 'specialPowerFired')).toHaveLength(0);
  });

  it('the Nomad dying breaks the channel', () => {
    const { g, nomad, wreck } = ready();
    expect(press(g, nomad, wreck)).toBe(true);
    g.run(60);
    nomad.slots.body?.kill();
    g.run(150);
    expect(rams(g, FRAY)).toHaveLength(0);
    expect(wrecks(g)).toHaveLength(1);
  });

  it('a wreck that is hitched mid-channel breaks it', () => {
    const { g, nomad, wreck } = ready();
    expect(press(g, nomad, wreck)).toBe(true);
    g.run(60);
    (wreckOf(wreck) as { towedBy: number }).towedBy = 99;
    g.run(150);
    expect(rams(g, FRAY)).toHaveLength(0);
  });

  it('a second press while it channels is refused', () => {
    const { g, nomad, wreck } = ready();
    expect(press(g, nomad, wreck)).toBe(true);
    expect(press(g, nomad, wreck)).toBe(false);
  });

  it('a rebuilt Null Directive machine costs Fray no upkeep (it follows the owner\'s faction, FI-6c-3); the draw is real when Fray is given brown-out tiers', () => {
    const consumption = (tiers: boolean): { drawn: number; made: boolean } => {
      const g = u2050World(4, tiers ? (files) => {
        const f = (files.factions?.entries as { id: string; brownoutTiers?: unknown }[]).find((x) => x.id === 'u2050.FactionFray') as { brownoutTiers?: unknown };
        f.brownoutTiers = { fireDeficit: 4, offlineDeficit: 8 };
      } : undefined, 300);
      const nomad = g.make('u2050.Nomad', FRAY, 500, 500);
      g.make('u2050.Mandate', KILN, 560, 500).slots.body?.kill(); // the Mandate is the Null Directive's template; Kiln owned it when it died
      g.run(READY);
      expect(press(g, nomad, wrecks(g)[0] as SimObject)).toBe(true);
      g.run(160);
      const made = g.world.objects().some((o) => o.template.id === 'u2050.Mandate' && o.owner === FRAY);
      return { drawn: g.world.players[FRAY]?.energyConsumption ?? 0, made };
    };
    expect(consumption(false)).toEqual({ drawn: 0, made: true });
    expect(consumption(true).made).toBe(true);
    expect(consumption(true).drawn).toBeGreaterThan(0);
  });
});
