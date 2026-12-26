// Fray's Tinker salvages a wreck by right-click (playtest report: "Fray players can't order a Tinker to salvage a wreck"). The sim's `gatherScrap` existed but nothing on the page sent it, and a
// person's idle Tinker never gathers alone. The real committed pack is read for the kinds of the Wreck and the Tinker.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Relationship } from '@threat-command/sim';
import { contextOrders, evaluateContext } from '../../src/input/context';
import type { ContextEnv, ContextTarget, ContextUnit } from '../../src/input/context';
import { cursorFor } from '../../src/input/mouse';

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const objects = JSON.parse(readFileSync(`${root}/content/packs/u2050-rules/rules/objects.json`, 'utf8')).entries as { id: string; kinds: string[] }[];
const kindsOf = (id: string): string[] => {
  const o = objects.find((e) => e.id === id);
  if (!o) throw new Error(`no ${id}`);
  return o.kinds;
};
const rel = (a: number, b: number): Relationship => (a === b ? 'allies' : 'neutrals' as Relationship);
const env: ContextEnv = { player: 1, relation: rel, canRally: false };
const at = { x: 300, y: 300 };

const wreck: ContextTarget = { id: 60, x: 300, y: 300, owner: 0, kinds: kindsOf('u2050.Wreck'), health: 1, construction: -1 };
const tinker: ContextUnit = { id: 2, x: 100, y: 100, owner: 1, kinds: kindsOf('u2050.Tinker'), health: 1, construction: -1, gatherer: true };
const tank: ContextUnit = { id: 3, x: 120, y: 100, owner: 1, kinds: ['selectable', 'vehicle'], health: 1, construction: -1 };
const keys = { ctrl: false, alt: false, shift: false };

describe('2050 salvage by right-click', () => {
  it('SV1: a Tinker right-clicked on a wreck gets gatherScrap and the salvage cursor', () => {
    expect(contextOrders([tinker], at, wreck, env)).toEqual([{ type: 'gatherScrap', player: 1, objects: [2], target: 60 }]);
    expect(evaluateContext([tinker], at, wreck, env, { legacy: true }).kind).toBe('salvage');
    expect(cursorFor({ model: 'alternate', armed: 'none', selection: [tinker], ground: at, target: wreck, env, keys })).toBe('salvage');
    expect(cursorFor({ model: 'default', armed: 'none', selection: [tinker], ground: at, target: wreck, env, keys })).toBe('salvage');
  });

  it('SV2: in a mixed selection the Tinker salvages and the rest follow the existing rule (a move to the neutral object)', () => {
    const cmds = contextOrders([tinker, tank], at, wreck, env);
    expect(cmds).toHaveLength(2);
    expect(cmds[0]).toEqual({ type: 'gatherScrap', player: 1, objects: [2], target: 60 });
    expect(cmds[1]).toMatchObject({ objects: [3] });
    expect(cmds[1]?.type).not.toBe('gatherScrap');
  });

  it('SV3: a selection with no Tinker gets no gatherScrap', () => {
    expect(contextOrders([tank], at, wreck, env).some((c) => c.type === 'gatherScrap')).toBe(false);
  });

  it('SV4: a Tinker on a target that is not a wreck is not sent to gather', () => {
    expect(contextOrders([tinker], at, { ...wreck, kinds: ['structure', 'prop'] }, env).some((c) => c.type === 'gatherScrap')).toBe(false);
  });
});
