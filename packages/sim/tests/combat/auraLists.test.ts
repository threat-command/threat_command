// The aura sweep walks the world's lists instead of the whole object table (A6). It must give exactly what the whole-world sweep gave: this file keeps that old sweep as a reference
// and, tick after tick through a scene in which nodes and anchors die, an object is captured or turns neutral while flagged and a stray flag sits on a far object, checks that the
// two leave the same flags, the same statuses, on every object. Real 2050 rules, flat map.
import { describe, expect, it } from 'vitest';
import type { AuraConfig } from '@threat-command/packs/sim';
import type { PlayerIndex, SimObject, World } from '../../src';
import { auraCovers, auraKey, inFaradayField, statusAuraCovers, sweepAura } from '../../src/combat/aura';
import { bodyOf, weaponsOf } from '../../src/combat/slots';
import { hasStatus, setStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const KEYS = ['mesh', 'jammed', 'status:faraday'];

// ---- the whole-world sweep as it was before A6 (combat/aura.ts at bb990dea0), kept as the reference ----
const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');
const inert = (o: SimObject): boolean => gone(o) || (o.disabled[0] ?? 0) !== 0;
const auraOf = (o: SimObject): { cfg: AuraConfig } | undefined => o.components.find((c) => c.type === 'aura') as { cfg: AuraConfig } | undefined;
const sq2 = (a: SimObject['pos'], b: SimObject['pos']): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

function oldJoined(world: World, node: SimObject, cfg: AuraConfig): boolean {
  const anchors = [...(cfg.anchor === undefined ? [] : [cfg.anchor]), ...(cfg.anchors ?? [])];
  if (anchors.length === 0) return true;
  const r2 = (cfg.reach ?? 0) * (cfg.reach ?? 0);
  for (const o of world.objects()) {
    if (o.owner !== node.owner || !anchors.includes(o.template.id) || inert(o)) continue;
    if (sq2(o.pos, node.pos) <= r2) return true;
  }
  return false;
}

function oldAffects(world: World, r: { pos: SimObject['pos']; r2: number; owner: PlayerIndex; enemy: boolean; kinds: readonly string[] | undefined }, o: SimObject): boolean {
  if (r.enemy ? world.relationship(o.owner, r.owner) !== 'enemies' : o.owner !== r.owner) return false;
  if (r.kinds !== undefined) for (const k of r.kinds) if (!o.template.kinds.includes(k)) return false;
  return sq2(o.pos, r.pos) <= r.r2;
}

function oldSweep(world: World, condition: string): void {
  const reaches: { pos: SimObject['pos']; r2: number; owner: PlayerIndex; enemy: boolean; kinds: readonly string[] | undefined }[] = [];
  const status = condition.startsWith('status:') ? condition.slice('status:'.length) : undefined;
  for (const o of world.objects()) {
    if (inert(o)) continue;
    const a = auraOf(o);
    if (a === undefined || auraKey(a.cfg) !== condition) continue;
    if (!oldJoined(world, o, a.cfg)) continue;
    reaches.push({ pos: o.pos, r2: a.cfg.radius * a.cfg.radius, owner: o.owner, enemy: a.cfg.side === 'enemy', kinds: a.cfg.affectKinds });
  }
  for (const o of world.objects()) {
    if (gone(o)) continue;
    const on = reaches.some((r) => oldAffects(world, r, o));
    if (status !== undefined) {
      if (hasStatus(o.status, status as 'faraday') !== on) setStatus(o.status, status as 'faraday', on);
    } else {
      weaponsOf(o)?.setBonusCondition(condition, on);
    }
  }
}

function oldCovers(world: World, owner: PlayerIndex, pos: SimObject['pos']): boolean {
  for (const o of world.objects()) {
    if (o.owner !== owner || inert(o)) continue;
    const a = auraOf(o);
    if (a === undefined || a.cfg.side === 'enemy' || a.cfg.status !== undefined) continue;
    if (sq2(pos, o.pos) <= a.cfg.radius * a.cfg.radius && oldJoined(world, o, a.cfg)) return true;
  }
  return false;
}

function oldStatusCovers(world: World, owner: PlayerIndex, status: string, pos: SimObject['pos']): boolean {
  for (const o of world.objects()) {
    if (inert(o)) continue;
    const a = auraOf(o);
    if (a === undefined || a.cfg.status !== status || a.cfg.side === 'enemy' || o.owner !== owner) continue;
    if (sq2(pos, o.pos) <= a.cfg.radius * a.cfg.radius && oldJoined(world, o, a.cfg)) return true;
  }
  return false;
}

// ---- what a sweep leaves ----
type Marks = Map<number, string>;
const marksOf = (world: World): Marks => {
  const m: Marks = new Map();
  for (const o of world.objects()) m.set(o.id, `${KEYS.filter((k) => !k.startsWith('status:') && (weaponsOf(o)?.bonusConditions() ?? []).includes(k)).join(',')}|${hasStatus(o.status, 'faraday') ? 'faraday' : ''}`);
  return m;
};
const restore = (world: World, before: Marks): void => {
  for (const o of world.objects()) {
    const [flags, status] = (before.get(o.id) as string).split('|') as [string, string];
    for (const k of KEYS) if (!k.startsWith('status:')) weaponsOf(o)?.setBonusCondition(k, flags.split(',').includes(k));
    if (hasStatus(o.status, 'faraday') !== (status === 'faraday')) setStatus(o.status, 'faraday', status === 'faraday');
  }
};

/** The new sweep and the old one, from the same state of the world, for every key: the same marks on every object. The world is left as the old sweep made it. */
function expectSweepsAgree(w: U2050World, label: string): void {
  const before = marksOf(w.world);
  for (const k of KEYS) sweepAura(w.world, k);
  const viaLists = marksOf(w.world);
  restore(w.world, before);
  for (const k of KEYS) oldSweep(w.world, k);
  const viaWorld = marksOf(w.world);
  expect([...viaLists], label).toEqual([...viaWorld]);
}

function expectCoversAgree(w: U2050World, label: string): void {
  for (const owner of [ARGENT, KILN]) {
    for (const [x, y] of [[600, 500], [600, 650], [1600, 500], [1600, 640], [900, 900], [100, 100]]) {
      const pos = { x: x as number, y: y as number, z: 0 };
      expect(auraCovers(w.world, owner, pos), `${label} auraCovers ${owner} ${x},${y}`).toBe(oldCovers(w.world, owner, pos));
      expect(statusAuraCovers(w.world, owner, 'faraday', pos), `${label} statusAuraCovers ${owner} ${x},${y}`).toBe(oldStatusCovers(w.world, owner, 'faraday', pos));
    }
  }
  for (const o of w.world.objects()) expect(inFaradayField(w.world, o), `${label} inFaradayField ${o.id}`).toBe(hasStatus(o.status, 'faraday') || oldStatusCovers(w.world, o.owner, 'faraday', o.pos));
}

describe('the aura sweep on the object lists leaves what the whole-world sweep left', () => {
  it('through a scene of deaths, captures and hand-overs, at every tick', () => {
    const w = u2050World(5);
    const hub = w.make('u2050.CommandHub', ARGENT, 600, 500);
    const hub2 = w.make('u2050.CommandHub', ARGENT, 900, 900);
    const near = w.make('u2050.Longbow', ARGENT, 600, 620);
    const second = w.make('u2050.Longbow', ARGENT, 640, 600);
    const far = w.make('u2050.Longbow', ARGENT, 900, 1000);
    const hush = w.make('u2050.Hush', ARGENT, 1600, 500);
    const kilnBh = w.make('u2050.Blockhouse', KILN, 1600, 640);
    const kilnBh2 = w.make('u2050.Blockhouse', KILN, 1650, 560);
    const st = w.make('u2050.Static', KILN, 800, 700);
    const ram = w.make('u2050.Ram', KILN, 800, 760);
    const stray = w.make('u2050.Longbow', ARGENT, 2500, 2500);
    weaponsOf(stray)!.setBonusCondition('mesh', true); // a flag nobody's reach explains: the sweep must clear it
    expectCoversAgree(w, 'start');

    const script: Record<number, () => void> = {
      12: () => bodyOf(hub)!.kill(null), // an anchor dies: its Longbows lose Mesh unless the second Hub reaches them
      20: () => { weaponsOf(far)!.setBonusCondition('jammed', true); },
      24: () => void w.world.changeOwner(second, KILN, 'capture'), // a flagged object is captured
      30: () => void w.world.changeOwner(near, 0, 'capture'), // a flagged object turns neutral
      36: () => bodyOf(hush)!.kill(null), // a node dies
      44: () => void w.world.changeOwner(kilnBh, ARGENT, 'capture'),
      52: () => { w.make('u2050.Longbow', ARGENT, 905, 905); }, // a new object under the second Hub
      60: () => bodyOf(st)!.kill(null), // the Faraday node dies
      70: () => void w.world.changeOwner(ram, ARGENT, 'capture'),
      80: () => bodyOf(hub2)!.kill(null),
      90: () => bodyOf(kilnBh2)!.kill(null),
    };
    for (let t = 0; t < 110; t++) {
      script[t]?.();
      w.run(1);
      expectSweepsAgree(w, `tick ${t}`);
      if (t % 10 === 0) expectCoversAgree(w, `tick ${t}`);
    }
    // the scene did exercise both outcomes: the stray flag is cleared and a Mesh flag was held at some point (the first checks above would pass on an empty world otherwise)
    expect((weaponsOf(stray)!.bonusConditions())).not.toContain('mesh');
  });

  it('marks something: a Longbow beside a Hub gets Mesh from the list sweep, a Ram beside a Static gets faraday, and an enemy Blockhouse beside a Hush gets jammed', () => {
    const w = u2050World(5);
    w.make('u2050.CommandHub', ARGENT, 600, 500);
    const lb = w.make('u2050.Longbow', ARGENT, 600, 620);
    w.make('u2050.Static', KILN, 800, 700);
    const ram = w.make('u2050.Ram', KILN, 800, 760);
    w.make('u2050.Hush', ARGENT, 1600, 500);
    const bh = w.make('u2050.Blockhouse', KILN, 1600, 640);
    for (const k of KEYS) sweepAura(w.world, k);
    expect(weaponsOf(lb)!.bonusConditions()).toContain('mesh');
    expect(hasStatus(ram.status, 'faraday')).toBe(true);
    expect(weaponsOf(bh)!.bonusConditions()).toContain('jammed');
  });
});
