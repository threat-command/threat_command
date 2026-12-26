// `fixture:base` is itself tested (Milestone 5 phase 0): every component config has the gen.rules/2 shape, every reference
// resolves, and every template can be created in a real world. A work package that refines a descriptor sees this fail first.
import { describe, expect, it } from 'vitest';
import { validateComponentConfig, validateComponentConfigV2, isSimComponentTypeV2 } from '@threat-command/packs/sim';
import { compileContent, createSim, flat, realParts } from '../../src';
import { baseRuleset } from './base';

const ruleset = baseRuleset();
const content = compileContent(ruleset);

describe('fixture:base', () => {
  it('has the contents the plan lists: two bases, eleven kinds of building and unit, three upgrades, command sets, a crate data, an OCL', () => {
    const ids = (ruleset.objects ?? []).map((o) => o.id).sort();
    expect(ids).toEqual([
      'fx.Barracks', 'fx.Chinook', 'fx.ChinaBarracks', 'fx.ChinaCommandCenter', 'fx.ChinaPowerPlant', 'fx.ChinaSupplyCenter', 'fx.CommandCenter', 'fx.Dozer',
      'fx.MoneyCrate', 'fx.Patriot', 'fx.PowerPlant', 'fx.RedGuard', 'fx.Ranger', 'fx.SupplyCenter', 'fx.SupplyDock', 'fx.Tank', 'fx.Truck', 'fx.WarFactory',
    ].sort());
    expect((ruleset.upgrades ?? []).map((u) => u.id).sort()).toEqual(['fx.UpgradeControlRods', 'fx.UpgradeRadar', 'fx.UpgradeSupplyLines']);
    expect(content.commandSets.size).toBe(4);
    expect(content.crates.size).toBe(1);
    expect(content.ocls.size).toBe(1);
    expect(content.factions.size).toBe(2);
    expect(content.gameData.valuePerSupplyBox).toBe(75);
    expect(content.gameData.multipleFactory).toBe(0.8);
    expect(content.gameData.ranks).toHaveLength(5);
  });

  it('every M5 component config validates against its gen.rules/2 descriptor, every body and AI config against gen.rules/1', () => {
    let m5 = 0;
    let m4 = 0;
    const seenTypes = new Set<string>();
    for (const o of ruleset.objects ?? []) {
      for (const c of o.components ?? []) {
        if (isSimComponentTypeV2(c.type)) {
          m5++;
          seenTypes.add(c.type);
          expect(validateComponentConfigV2(c.type, c.config).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        } else if (c.type.startsWith('body.') || c.type.startsWith('ai.')) {
          m4++;
          expect(validateComponentConfig(c.type, c.config ?? {}).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        }
      }
    }
    expect(m5).toBeGreaterThanOrEqual(30);
    expect(m4).toBeGreaterThanOrEqual(18);
    for (const t of ['production', 'productionExit.default', 'productionExit.queue', 'ai.dozer', 'ai.supplyTruck', 'ai.chinook', 'dock.supplyCenter', 'dock.supplyWarehouse', 'onCreate.supplyCenter', 'onCreate.supplyWarehouse', 'onCreate.grantUpgrade', 'powerPlant', 'upgrade.powerPlant', 'radar', 'upgrade.radar', 'spawn', 'crate.money']) {
      expect(seenTypes.has(t), t).toBe(true);
    }
  });

  it('every reference resolves: commands, command sets, prerequisites, spawn templates, upgrades, crates, factions, OCLs', () => {
    const objectIds = new Set(content.templates.map((t) => t.id));
    for (const cmd of content.commands.values()) {
      if (cmd.object !== null) expect(objectIds.has(cmd.object), `${cmd.id} -> ${cmd.object}`).toBe(true);
      if (cmd.upgrade !== null) expect(content.upgrades.has(cmd.upgrade), `${cmd.id} -> ${cmd.upgrade}`).toBe(true);
    }
    for (const set of content.commandSets.values()) for (const s of set.slots) expect(content.commands.has(s.command), `${set.id} slot ${s.slot}`).toBe(true);
    for (const t of content.templates) {
      if (t.commandSet !== null) expect(content.commandSets.has(t.commandSet), `${t.id} -> ${t.commandSet}`).toBe(true);
      for (const p of t.prerequisites) if ('anyOfObjects' in p) for (const o of p.anyOfObjects) expect(objectIds.has(o), `${t.id} prerequisite ${o}`).toBe(true);
      for (const c of t.components) {
        const cfg = c.config as Record<string, unknown>;
        if (c.type === 'spawn') for (const s of cfg.spawnTemplates as string[]) expect(objectIds.has(s), `${t.id} spawns ${s}`).toBe(true);
        if (c.type === 'onCreate.grantUpgrade') expect(content.upgrades.has(cfg.upgradeToGrant as string)).toBe(true);
        if (c.type === 'upgrade.radar') for (const u of cfg.triggeredBy as string[]) expect(content.upgrades.has(u)).toBe(true);
        if (c.type === 'ai.chinook') expect(content.upgrades.has(cfg.upgradedSupplyBoostUpgrade as string)).toBe(true);
      }
    }
    for (const crate of content.crates.values()) for (const c of crate.crates) expect(objectIds.has(c.object)).toBe(true);
    for (const f of content.factions.values()) {
      expect(objectIds.has(f.startingBuilding as string)).toBe(true);
      for (const u of f.startingUnits) expect(objectIds.has(u)).toBe(true);
    }
    for (const ocl of content.ocls.values()) for (const s of ocl.steps) if (s.kind === 'createObject') for (const o of s.objects) expect(objectIds.has(o)).toBe(true);
  });

  it('compiles the literal economy values: costs, build times, energy, prerequisites and the dock geometry', () => {
    const t = (id: string) => content.template(id)!;
    expect(t('fx.Dozer').cost).toEqual({ money: 1000, buildTimeSec: 5, refund: 0 });
    expect(t('fx.Barracks').cost).toEqual({ money: 600, buildTimeSec: 10, refund: 0 });
    expect(t('fx.SupplyCenter').cost.refund).toBe(400);
    expect(t('fx.PowerPlant').energy).toEqual({ production: 5, bonus: 5 });
    expect(t('fx.ChinaPowerPlant').energy).toEqual({ production: 10, bonus: 5 });
    expect(t('fx.WarFactory').energy.production).toBe(-1);
    expect(t('fx.Patriot').energy.production).toBe(-3);
    expect(t('fx.Patriot').kinds).toContain('powered');
    expect(t('fx.WarFactory').prerequisites).toEqual([{ anyOfObjects: ['fx.SupplyCenter', 'fx.ChinaSupplyCenter'] }]);
    expect(t('fx.Tank').buildCompletion).toBe('appearsAtRallyPoint');
    expect(t('fx.SupplyCenter').dock?.waiting).toHaveLength(2);
    expect(t('fx.SupplyDock').dock?.start).toEqual({ x: -40, y: 0, z: 0 });
    expect(t('fx.Truck').dock).toBeNull();
  });

  it('every template can be created in a real world; with the four packages merged no component is unported', () => {
    const map = flat(80, 60);
    const parts = realParts(map, content);
    const world = createSim({
      seed: 1, content: parts.content ?? content, map, players: [{ index: 1, faction: 'fx.FactionUsa', color: 1 }], factories: parts.factories, services: parts.services, debugCommands: true,
    });
    parts.bind?.(world);
    for (const t of content.templates) world.buildComplete(world.create(t.id, 1, { x: 400, y: 400, z: 0 }, 0));
    const reported = world.step().events.filter((e) => e.type === 'unportedComponent').map((e) => (e as { componentType: string }).componentType);
    expect(content.templates.length).toBeGreaterThan(10);
    expect(reported).toEqual([]);
  });
});
