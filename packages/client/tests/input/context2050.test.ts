// Report 20261024-215347 (solar.io: "I should be able to select this Ferry and task it to get resources from this location"). The right-click ladder offers the dock rung to
// units of kind `harvester` (ContextUnit.kinds, the catalog's kinds of the template), and the 2050 Ferry, a flying supply harvester, had no such kind, so a right-click on a
// supply dock moved it next to the dock and stopped. Zero Hour's Chinook has `harvester` (the real committed pack is read here, not a hand-written kind list).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Relationship } from '@threat-command/sim';
import { contextOrders } from '../../src/input/context';
import type { ContextEnv } from '../../src/input/context';

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const objects = JSON.parse(readFileSync(`${root}/content/packs/u2050-rules/rules/objects.json`, 'utf8')).entries as { id: string; kinds: string[] }[];
const kindsOf = (id: string): string[] => {
  const o = objects.find((e) => e.id === id);
  if (!o) throw new Error(`no ${id}`);
  return o.kinds;
};
const rel = (a: number, b: number): Relationship => (a === b ? 'allies' : 'neutrals' as Relationship);
const env: ContextEnv = { player: 1, relation: rel, canRally: false };

describe('2050 supply gathering by right-click', () => {
  it('FD1: the Argent Ferry (flying harvester) right-clicked on a neutral supply dock gets a dock order, not a move', () => {
    const ferry = { id: 2, x: 100, y: 100, owner: 1, kinds: kindsOf('u2050.Ferry'), health: 1, construction: -1 };
    const dock = { id: 50, x: 300, y: 300, owner: 0, kinds: kindsOf('u2050.SupplyDock'), health: 1, construction: -1 };
    expect(contextOrders([ferry], { x: 300, y: 300 }, dock, env)).toEqual([{ type: 'dock', player: 1, objects: [2], target: 50 }]);
  });

  it('FD2: every 2050 harvester (Ferry, Hauler, Tinker) is a harvester kind, so each docks on a supply source', () => {
    for (const id of ['u2050.Ferry', 'u2050.Hauler', 'u2050.Tinker']) expect(kindsOf(id), id).toContain('harvester');
  });
});

// Report 20261116-184140 (solar.io: "Hackers can't enter the building"). A right-click of a Cipher on its own Command Hub gave a move: the click rules knew only
// `container.garrison` seats (garrisonMax) and the hub has a hacker bay (`container.hackers`), so no enter order was ever offered.
describe('2050 hackers entering their hacker bay by right-click', () => {
  const hub = { id: 50, x: 300, y: 300, owner: 1, kinds: kindsOf('u2050.CommandHub'), health: 1, construction: -1, hackerBay: true };
  const cipher = { id: 2, x: 100, y: 100, owner: 1, kinds: kindsOf('u2050.Cipher'), health: 1, construction: -1 };

  it('HB1: a Cipher right-clicked on its own Command Hub gets an enter order, not a move', () => {
    expect(contextOrders([cipher], { x: 300, y: 300 }, hub, env)).toEqual([{ type: 'enter', player: 1, objects: [2], target: 50 }]);
  });

  it('HB2: a non-hacker infantry (Warden) is not sent into the bay, and an enemy hub takes no hacker', () => {
    const warden = { id: 3, x: 100, y: 100, owner: 1, kinds: kindsOf('u2050.Warden'), health: 1, construction: -1 };
    expect(contextOrders([warden], { x: 300, y: 300 }, hub, env).map((c) => c.type)).not.toContain('enter');
    expect(contextOrders([cipher], { x: 300, y: 300 }, { ...hub, owner: 2 }, env).map((c) => c.type)).not.toContain('enter');
  });
});
