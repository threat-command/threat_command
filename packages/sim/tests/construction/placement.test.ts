// Placement legality (WP-B; EA BuildAssistant::isLocationLegalToBuild; docs/components/placement.md). The vectors in
// tests/vectors/placement.json are derived by hand from footprints, the 30 margin, the height limit 10 and the supply border 20.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BuildCheck, DisabledType, LegalBuildCode, MapSource } from '../../src';
import { flat } from '../../src';
import { buildMap, pool } from '../../src/map/synthetic';
import { bWorld } from '../fixtures/baseBWorld';

interface Vec {
  name: string;
  map: { kind: 'flat' | 'ramp' | 'strip' | 'cliff'; slope?: number };
  objects: { template: string; owner: number; x: number; y: number; disabled?: DisabledType }[];
  builder: { template: string; owner: number; x: number; y: number } | null;
  template: string;
  pos: [number, number];
  yaw: number;
  flags: BuildCheck[];
  expect: LegalBuildCode;
  basis: string;
}
const vectors = (JSON.parse(readFileSync(new URL('../vectors/placement.json', import.meta.url), 'utf8')) as { cases: Vec[] }).cases;

function mapOf(m: Vec['map']): MapSource {
  switch (m.kind) {
    case 'flat': return flat(120, 80, 0);
    case 'ramp': return buildMap(120, 80, (i) => (m.slope as number) * 10 * i);
    case 'strip': return pool({ cells: [120, 80], base: 0, polygon: [[500, -10], [700, -10], [700, 810], [500, 810]], height: 5 });
    case 'cliff': return buildMap(120, 80, (i) => (i >= 60 ? 100 : 0));
  }
}

function run(v: Vec): LegalBuildCode {
  const b = bWorld({ map: mapOf(v.map) });
  for (const o of v.objects) {
    const obj = b.place(o.template, o.owner, o.x, o.y);
    if (o.disabled !== undefined) b.world.setDisabled(obj, o.disabled, true);
  }
  const builder = v.builder === null ? null : b.place(v.builder.template, v.builder.owner, v.builder.x, v.builder.y);
  b.run(1); // structures register their footprints at the end of the tick
  return b.world.services.buildAssistant.isLegalToBuild(builder, v.template, { x: v.pos[0], y: v.pos[1] }, v.yaw, v.flags);
}

describe('placement vectors', () => {
  it('has the cases it is meant to have (the count is asserted so an empty file cannot pass)', () => {
    expect(vectors.length).toBe(52);
    const codes = new Set(vectors.map((v) => v.expect));
    for (const c of ['ok', 'restrictedTerrain', 'notFlatEnough', 'objectsInTheWay', 'noClearPath', 'tooCloseToSupplies', 'genericFailure']) expect(codes.has(c as LegalBuildCode), c).toBe(true);
  });

  it.each(vectors.map((v) => [v.name, v] as const))('%s', (_name, v) => {
    expect(run(v), v.basis).toBe(v.expect);
  });
});

describe('placement rules the vectors do not reach', () => {
  it('the shroud check is EA SHROUD_REVEALED (M6-D9): the cell at the position must be clear, for a human builder, before any other check', () => {
    const b = bWorld({ fog: true });
    const d = b.place('fx.BDozer', 1, 300, 300); // the dozer looks from the moment it exists (range 150 here)
    const legal = (x: number, y: number, flags: BuildCheck[]): LegalBuildCode => b.world.services.buildAssistant.isLegalToBuild(d, 'fx.Hut', { x, y }, 0, flags);
    expect(b.world.vision.cell(1, 7, 7)).toBe('clear'); // (300, 300)
    expect(legal(400, 400, ['shroud'])).toBe('ok'); // cell (10, 10) is within the dozer's 4-cell circle
    expect(legal(900, 700, ['shroud'])).toBe('shroud'); // nothing has looked there
    // first among the checks: a shrouded spot that is also off the terrain rules answers 'shroud', so the other codes cannot probe the dark
    expect(legal(900, 700, ['shroud', 'terrain', 'noOverlap'])).toBe('shroud');
    expect(legal(900, 700, ['terrain'])).toBe('ok'); // without the flag the check is skipped
  });

  it('a computer builder is not held to it (EA\'s AI passes no SHROUD_REVEALED)', () => {
    const b = bWorld({ fog: true });
    b.world.players[2]!.type = 'computer';
    const d = b.place('fx.BDozer', 2, 300, 300);
    expect(b.world.services.buildAssistant.isLegalToBuild(d, 'fx.Hut', { x: 900, y: 700 }, 0, ['shroud'])).toBe('ok');
  });

  it('the footprint the assistant reports is the pathfinder cells of the template at that place', () => {
    const b = bWorld();
    const cells = b.world.services.buildAssistant.footprint('fx.Hut', { x: 400, y: 400 }, 0);
    // EA rasterises a box from its top-left corner in 5-unit steps (classify.ts footprintCells): a 40 x 40 box centered at (400, 400)
    // samples x = 380..415 (cells 38..41) and y = 420..385 (cells 42..38, the top edge included): 4 x 5 = 20 cells
    expect(cells.length).toBe(20);
    expect(Math.min(...cells.map((c) => c.cx))).toBe(38);
    expect(Math.max(...cells.map((c) => c.cx))).toBe(41);
    expect(Math.min(...cells.map((c) => c.cy))).toBe(38);
    expect(Math.max(...cells.map((c) => c.cy))).toBe(42);
    expect(b.world.services.buildAssistant.footprint('fx.NoSuchThing', { x: 0, y: 0 }, 0)).toEqual([]);
  });

  it('an allied unit that is using an ability does not get shoved: the site is blocked', () => {
    const b = bWorld();
    const d = b.place('fx.BDozer', 1, 300, 300);
    const t = b.place('fx.Tank', 1, 400, 400);
    expect(b.world.services.buildAssistant.isLegalToBuild(d, 'fx.Hut', { x: 400, y: 400 }, 0, ['noOverlap'])).toBe('ok');
    (t.status as Uint32Array)[0] = (t.status[0] ?? 0) | (1 << 25); // 'usingAbility' (STATUS_NAMES index 25)
    expect(b.world.services.buildAssistant.isLegalToBuild(d, 'fx.Hut', { x: 400, y: 400 }, 0, ['noOverlap'])).toBe('objectsInTheWay');
  });
});
