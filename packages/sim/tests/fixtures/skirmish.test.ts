// `fixture:skirmish` is itself tested (Milestone 6 phase 0): every component config has its descriptor's shape, every reference resolves, the map has the
// paths and areas the plan lists, and every template can be created in a real world (the only unported component is the airfield's `parkingPlace`, WP-B's).
import { describe, expect, it } from 'vitest';
import {
  isSimComponentTypeV2, isSimComponentTypeV3, validateComponentConfig, validateComponentConfigV2, validateComponentConfigV3, validateSimMap,
} from '@threat-command/packs/sim';
import { areaByName, compileContent, createSim, pointInPolygon, realParts, waypointsWithLabel } from '../../src';
import { SKIRMISH_STARTS, skirmishMap, skirmishRuleset, skirmishSimMap } from './skirmish';

const ruleset = skirmishRuleset();
const content = compileContent(ruleset);

describe('fixture:skirmish contents', () => {
  it('is fixture:base plus the airfields, a second tank, a jet and a helicopter, with three factions', () => {
    const ids = new Set((ruleset.objects ?? []).map((o) => o.id));
    for (const id of ['fx.CommandCenter', 'fx.ChinaCommandCenter', 'fx.Dozer', 'fx.PowerPlant', 'fx.Barracks', 'fx.SupplyCenter', 'fx.WarFactory', 'fx.Ranger', 'fx.RedGuard', 'fx.Tank']) {
      expect(ids.has(id), id).toBe(true);
    }
    for (const id of ['fx.Airfield', 'fx.ChinaAirfield', 'fx.HeavyTank', 'fx.Jet', 'fx.Heli']) expect(ids.has(id), id).toBe(true);
    expect([...content.factions.keys()].sort()).toEqual(['fx.FactionChina', 'fx.FactionTest', 'fx.FactionUsa']);
    expect([...content.skirmishAi.keys()].sort()).toEqual(['fx.FactionChina', 'fx.FactionUsa']); // FactionTest has no plan: the demo controller answers it
  });

  it('every component config validates against its descriptor (M6, M5 and M4 types)', () => {
    let m6 = 0;
    for (const o of ruleset.objects ?? []) {
      for (const c of o.components ?? []) {
        if (isSimComponentTypeV3(c.type)) {
          m6++;
          expect(validateComponentConfigV3(c.type, c.config).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        } else if (isSimComponentTypeV2(c.type)) {
          expect(validateComponentConfigV2(c.type, c.config).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        } else if (c.type.startsWith('body.') || c.type.startsWith('ai.')) {
          expect(validateComponentConfig(c.type, c.config ?? {}).errors, `${o.id}.${c.key} (${c.type})`).toEqual([]);
        }
      }
    }
    expect(m6).toBe(2); // the two airfields' parkingPlace
  });

  it('the airfields hold four slots on two runways with literal bones, and nothing else parks', () => {
    for (const id of ['fx.Airfield', 'fx.ChinaAirfield']) {
      const p = content.template(id)!.parking!;
      expect(p.slots).toHaveLength(p.rows * p.cols);
      expect(p.runways).toHaveLength(2);
      for (const slot of p.slots) expect(slot.runway).toBeLessThan(p.runways.length);
    }
    expect(content.templates.filter((t) => t.parking !== null && t.parking !== undefined).map((t) => t.id)).toEqual(['fx.Airfield', 'fx.ChinaAirfield']);
  });

  it('every reference resolves: command buttons, prerequisites, AI plan templates, roster', () => {
    const objectIds = new Set(content.templates.map((t) => t.id));
    for (const cmd of content.commands.values()) if (cmd.object !== null) expect(objectIds.has(cmd.object), `${cmd.id} -> ${cmd.object}`).toBe(true);
    for (const set of content.commandSets.values()) for (const s of set.slots) expect(content.commands.has(s.command), `${set.id} slot ${s.slot}`).toBe(true);
    for (const t of content.templates) {
      if (t.commandSet !== null) expect(content.commandSets.has(t.commandSet), `${t.id} -> ${t.commandSet}`).toBe(true);
      for (const p of t.prerequisites) if ('anyOfObjects' in p) for (const o of p.anyOfObjects) expect(objectIds.has(o), `${t.id} prerequisite ${o}`).toBe(true);
    }
    for (const ai of content.skirmishAi.values()) {
      const scripts = new Set(ai.scripts.map((s) => s.name));
      for (const b of ai.buildList) expect(objectIds.has(b.template), b.template).toBe(true);
      for (const team of ai.teams) {
        for (const u of team.units) expect(objectIds.has(u.template), u.template).toBe(true);
        for (const ref of [team.productionCondition, team.onCreate, ...team.genericHooks]) if (ref !== null) expect(scripts.has(ref), `${team.name} -> ${ref}`).toBe(true);
      }
      expect(ai.sideInfo.baseDefense === null || objectIds.has(ai.sideInfo.baseDefense)).toBe(true);
    }
  });

  it('the plan is the one the plan describes: escalation every 10 s, one wave, two teams, three build-list entries', () => {
    for (const ai of content.skirmishAi.values()) {
      expect(ai.scripts.find((s) => s.name === 'Escalation')?.delayTicks).toBe(300);
      expect(ai.scripts.filter((s) => s.name.startsWith('Wave')).map((s) => s.name)).toEqual(['Wave set', 'Wave launch', 'Wave attack']); // one wave: set once, launched, attacked
      expect(ai.teams).toHaveLength(2);
      expect(ai.buildList).toHaveLength(3);
    }
  });

  it('every template can be created in a real world and no component is unported (WP-B ported parkingPlace)', () => {
    const map = skirmishMap();
    const parts = realParts(map, content);
    const world = createSim({
      seed: 1, content: parts.content ?? content, map, players: [{ index: 1, faction: 'fx.FactionUsa', color: 1 }], factories: parts.factories, services: parts.services, debugCommands: true,
    });
    parts.bind?.(world);
    for (const t of content.templates) world.buildComplete(world.create(t.id, 1, { x: 400, y: 400, z: 0 }, 0));
    const reported = world.step().events.filter((e) => e.type === 'unportedComponent').map((e) => (e as { componentType: string }).componentType);
    expect(reported).toEqual([]);
  });
});

describe('the fixture map', () => {
  const map = skirmishMap();

  it('is 120 x 120 cells with two start waypoints', () => {
    expect(map.extent.hi).toEqual({ x: 1200, y: 1200 });
    expect(map.waypoints.filter((w) => /^player\dStart$/.test(w.name)).map((w) => [w.name, w.pos.x, w.pos.y])).toEqual([['player1Start', 150, 150], ['player2Start', 1050, 1050]]);
    expect(SKIRMISH_STARTS).toHaveLength(2);
  });

  it('has the six approach paths, three linked waypoints each, ending at the start they are named for', () => {
    for (const label of ['Center1', 'Center2', 'Flank1', 'Flank2', 'Backdoor1', 'Backdoor2']) {
      const wps = waypointsWithLabel(map, label);
      expect(wps.map((w) => w.name), label).toEqual([`${label}a`, `${label}b`, `${label}c`]);
      expect(wps[0]?.links).toEqual([`${label}b`]);
      expect(wps[1]?.links).toEqual([`${label}c`]);
      expect(wps[2]?.links).toBeUndefined();
    }
    const end1 = waypointsWithLabel(map, 'Center1').at(-1)!.pos;
    const end2 = waypointsWithLabel(map, 'Center2').at(-1)!.pos;
    expect(Math.hypot(end1.x - 150, end1.y - 150)).toBeLessThan(120); // Center1 ends near start 1
    expect(Math.hypot(end2.x - 1050, end2.y - 1050)).toBeLessThan(120);
    expect(waypointsWithLabel(map, 'Nope')).toEqual([]);
  });

  it('has the perimeter and combat areas, and a start lies inside its own perimeters only', () => {
    expect(map.areas?.map((a) => a.name).sort()).toEqual(['CombatZone', 'InnerPerimeter1', 'InnerPerimeter2', 'OuterPerimeter1', 'OuterPerimeter2']);
    const inside = (name: string, p: { x: number; y: number }): boolean => pointInPolygon(p, areaByName(map, name)!.points);
    expect(inside('InnerPerimeter1', SKIRMISH_STARTS[0])).toBe(true);
    expect(inside('OuterPerimeter1', SKIRMISH_STARTS[0])).toBe(true);
    expect(inside('InnerPerimeter1', SKIRMISH_STARTS[1])).toBe(false);
    expect(inside('InnerPerimeter2', SKIRMISH_STARTS[1])).toBe(true);
    expect(inside('CombatZone', { x: 600, y: 600 })).toBe(true);
    expect(inside('CombatZone', SKIRMISH_STARTS[0])).toBe(false);
    expect(areaByName(map, 'Nowhere')).toBeUndefined();
  });

  it('the gen.sim-map/0 form validates and builds the same waypoints and areas', () => {
    const file = skirmishSimMap();
    expect(validateSimMap(file).errors).toEqual([]);
    const wps = (file as { waypoints: unknown[] }).waypoints;
    expect(wps).toHaveLength(map.waypoints.length);
    expect((file as { areas: unknown[] }).areas).toHaveLength(5);
  });
});
