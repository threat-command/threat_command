// Null Directive generals, slice N6 (docs/plans/2050-generals-null-build.md): the Batch, Swarm's rank 2 card unit, on the committed 2050 rules. A walking fabricator, unarmed, that prints Stalkers
// and Rippers at its rear. It reads the player factor `batch.print` (build time of what it prints) and Rapid Print Surge (four times as fast), as the Fabricator reads the surge. It belongs to no
// general's (Swarm's) and the tests make it directly. Every expected number is written out here.
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef, SimObject } from '../../src';
import { ND, ndWorld } from '../fixtures/u2050Nd';
import type { NdWorld } from '../fixtures/u2050Nd';
import { loadU2050Files } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

type Comp = { type: string; config: Record<string, unknown> };
type Entry = Record<string, unknown> & { id: string; buildable?: string; kinds: string[]; components?: Comp[]; cost: { money: number }; weaponSets?: unknown[] };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];
const find = (id: string, files: RulesFiles = loadU2050Files()): Entry => entries(files, 'objects').find((o) => o.id === id)!;
const comp = (id: string, type: string): Comp => find(id).components!.find((c) => c.type === type)!;
const HOST = 'test.Upgrade_BatchLines';
const withFactor = (factor: number) => (files: RulesFiles): void => {
  const fx: PlayerEffectsDef = { factors: { 'batch.print': factor } };
  entries(files, 'upgrades').push({ id: HOST, label: HOST, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, playerEffects: fx, unmapped: [] } as unknown as Entry);
};

describe('the Batch in the rules', () => {
  it('is a Null machine vehicle: 900 hp, cost 1400, unarmed, a mobile factory that reads batch.print and Rapid Print Surge', () => {
    const b = find('u2050.Batch');
    expect(b.kinds).toContain('machine');
    expect(b.kinds).toContain('vehicle');
    expect(b.buildable).toBe('yes');
    expect(b.cost.money).toBe(1400);
    expect((b.components!.find((c) => c.type === 'body.active')!.config as { maxHealth: number }).maxHealth).toBe(900);
    expect(b.weaponSets ?? []).toHaveLength(0);
    const p = comp('u2050.Batch', 'production').config;
    expect([p['trainFactor'], p['printSurge']]).toEqual(['batch.print', true]);
    expect(comp('u2050.Batch', 'productionExit.queue').config['unitCreatePoint']).toEqual({ x: -44, y: 0, z: 0 });
  });

  it('marks the Fabricator for Rapid Print Surge and no other producer in the Null rules, with the Fabricator\'s rate unchanged', () => {
    const p = comp('u2050.Fabricator', 'production').config;
    expect([p['printSurge'], p['buildRate']]).toEqual([true, 1.15]);
    expect(p['trainFactor']).toBeUndefined();
    const marked = entries(loadU2050Files(), 'objects').filter((o) => o.id.startsWith('u2050.') && o.components?.some((c) => c.type === 'production' && c.config['printSurge'] === true)).map((o) => o.id).sort();
    expect(marked).toEqual(['u2050.Batch', 'u2050.Fabricator']);
  });

  it('is the Swarm general\'s: its button is on the Swarm Fabricator bar only, and a train order is refused to Standard and to Swarm without the card, and taken with the general, the card and the Escalation Protocol', () => {
    const sets = entries(loadU2050Files(), 'commandSets') as unknown as { id: string; slots: { command: string }[] }[];
    expect(sets.filter((x) => x.slots.some((sl) => sl.command === 'u2050.Cmd_TrainBatch')).map((x) => x.id)).toEqual(['u2050.Set_Fabricator_Swarm']);
    const order = (nullSetup?: { upgrades: string[]; sciences: string[] }) => {
      const w = ndWorld(1, undefined, true, nullSetup);
      const core = w.make('u2050.Core', ND, 100, 100);
      for (const y of [200, 260, 320]) w.make('u2050.Reactor', ND, 200, y);
      const fab = w.make('u2050.Fabricator', ND, 400, 100);
      w.world.enqueue({ type: 'upgrade', player: ND, objects: [core.id], upgrade: 'u2050.Upgrade_EscalationProtocol' });
      for (let i = 0; i < 3600 && !w.world.players[ND]!.upgrades.has('u2050.Upgrade_EscalationProtocol'); i++) w.run(1);
      expect(w.world.players[ND]!.upgrades.has('u2050.Upgrade_EscalationProtocol')).toBe(true);
      w.world.enqueue({ type: 'train', player: ND, objects: [fab.id], template: 'u2050.Batch' });
      const events = w.run(60);
      return events.filter((e) => e.type === 'commandRejected').length;
    };
    expect(order()).toBe(1); // Standard
    expect(order({ upgrades: ['u2050.Upgrade_GeneralSwarm'], sciences: [] })).toBe(1); // Swarm, no card yet
    expect(order({ upgrades: ['u2050.Upgrade_GeneralSwarm'], sciences: ['u2050.Science_Card_Swarm_R2_Batch', 'u2050.Science_Unit_Batch'] })).toBe(0); // the card grants Science_Unit_Batch on purchase (grantsSciences); a setup list grants only what it names, so both are named
  });

  it('has its own command set that trains Stalkers and Rippers', () => {
    const cmds = entries(loadU2050Files(), 'commandSets').find((s) => s.id === 'u2050.Set_Batch') as unknown as { slots: { command: string }[] };
    const names = cmds.slots.map((s) => s.command);
    expect(names).toContain('u2050.Cmd_TrainStalker');
    expect(names).toContain('u2050.Cmd_TrainRipper');
  });
});

/** A Null world with a Core, Reactors (a unit draws power) and a Batch at (600, 600), standing. */
function scene(edit?: (files: RulesFiles) => void) {
  const w = ndWorld(3, edit);
  w.make('u2050.Core', ND, 100, 100);
  for (const y of [200, 260, 320]) w.make('u2050.Reactor', ND, 200, y);
  const batch = w.make('u2050.Batch', ND, 600, 600);
  w.make('u2050.CommandBunker', 2, 2500, 2500);
  w.run(2);
  return { w, batch };
}
const made = (w: NdWorld, template: string): SimObject[] => w.world.objects().filter((o) => o.template.id === template);
/** Ticks from the order until the first `template` unit is produced (-1 if none within `max`). */
function ticksFor(w: NdWorld, batch: SimObject, template: string, max = 1500): number {
  const t0 = w.world.tick;
  w.world.enqueue({ type: 'train', player: ND, objects: [batch.id], template });
  for (let i = 0; i < max; i++) if (w.run(1).some((e) => e.type === 'unitProduced')) return w.world.tick - t0;
  return -1;
}

describe('the Batch in play', () => {
  it('walks forward and prints a Stalker and a Ripper at its rear, behind it in the direction it walks', () => {
    for (const unit of ['u2050.Stalker', 'u2050.Ripper']) {
      const { w, batch } = scene();
      w.world.enqueue({ type: 'move', player: ND, objects: [batch.id], to: { x: 1200, y: 600 } });
      w.run(30);
      const x0 = batch.pos.x;
      w.world.enqueue({ type: 'train', player: ND, objects: [batch.id], template: unit });
      let t = 0;
      while (made(w, unit).length === 0 && t < 1500) { w.run(1); t++; }
      const u = made(w, unit)[0]!;
      expect(u, unit).toBeDefined();
      expect(batch.pos.x - x0, `${unit}: the Batch kept walking while it printed`).toBeGreaterThan(20);
      expect(u.pos.x, `${unit}: printed at the rear`).toBeLessThan(batch.pos.x - 20);
      expect(Math.abs(u.pos.y - batch.pos.y), unit).toBeLessThan(30);
    }
  });

  it('prints in a set time, and under batch.print 0.75 in three quarters of it (Stalker and Ripper); with no named factor the time is unchanged', () => {
    for (const unit of ['u2050.Stalker', 'u2050.Ripper']) {
      const base = (() => { const s = scene(); return ticksFor(s.w, s.batch, unit); })();
      expect(base, unit).toBeGreaterThan(60);
      const s = scene(withFactor(0.75));
      s.w.world.services.economy.addPlayerUpgrade(ND, HOST);
      expect(ticksFor(s.w, s.batch, unit), unit).toBe(Math.ceil(base * 0.75));
    }
  });

  it('under Rapid Print Surge it prints four times as fast (the whole entry in a quarter of the time, to a tick or two)', () => {
    for (const unit of ['u2050.Stalker', 'u2050.Ripper']) {
      const full = (() => { const s = scene(); return ticksFor(s.w, s.batch, unit); })();
      const { w, batch } = scene();
      w.world.players[ND]!.printSurgeUntil = w.world.tick + 600;
      const fast = ticksFor(w, batch, unit);
      expect(fast, unit).toBeGreaterThan(0);
      expect(fast, unit).toBeLessThanOrEqual(Math.ceil((full - 1) / 4) + 2);
      expect(fast, unit).toBeLessThan(full / 3);
    }
  });

  it('batch.print and the surge together: three quarters of the time at four times the speed', () => {
    const base = (() => { const s = scene(); return ticksFor(s.w, s.batch, 'u2050.Stalker'); })();
    const { w, batch } = scene(withFactor(0.75));
    w.world.services.economy.addPlayerUpgrade(ND, HOST);
    w.world.players[ND]!.printSurgeUntil = w.world.tick + 600;
    expect(ticksFor(w, batch, 'u2050.Stalker')).toBeLessThanOrEqual(Math.ceil((Math.ceil(base * 0.75) - 1) / 4) + 2);
  });

  it('a Fabricator under the surge still prints four times as fast with the shipped flag, and batch.print does not slow or speed it', () => {
    const run = (surge: boolean, factored: boolean): number => {
      const w = ndWorld(3, factored ? withFactor(0.5) : undefined);
      w.make('u2050.Core', ND, 100, 100);
      for (const y of [200, 260, 320]) w.make('u2050.Reactor', ND, 200, y);
      const fab = w.make('u2050.Fabricator', ND, 500, 100);
      w.make('u2050.CommandBunker', 2, 2500, 2500);
      w.run(2);
      if (factored) w.world.services.economy.addPlayerUpgrade(ND, HOST);
      if (surge) w.world.players[ND]!.printSurgeUntil = w.world.tick + 600;
      return ticksFor(w, fab, 'u2050.Stalker');
    };
    const plain = run(false, false);
    expect(run(false, true), 'batch.print is the Batch\'s alone').toBe(plain);
    expect(run(true, false)).toBeLessThanOrEqual(Math.ceil((plain - 1) / 4) + 2);
  });
});
