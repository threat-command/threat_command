// Fray's Scrap (docs/plans/2050-faction-identity.md section 4.3, docs/components/scrap.md) on the real 2050 rules, and the gate that keeps it out of Zero Hour. Expected numbers are written out by hand:
// a Rattler costs 700 (retune 1), a quarter of it is 175 scrap; a Ram costs 630, 157.
import { describe, expect, it } from 'vitest';
import { compileContent, decodeSnapshot, encodeSnapshot, rulesetFromFiles } from '../../src';
import type { SimObject } from '../../src';
import { partsU2050 } from '../../src/parts/u2050';
import { wreckOf } from '../../src/scrap';
import { glaRuleset } from '../fixtures/glaEngine';
import { glaWorld } from '../fixtures/glaWorld';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;

const wrecks = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
const kill = (g: U2050World, o: SimObject): void => {
  o.slots.body?.kill();
  g.run(2);
};

describe('the gate: Scrap exists only for content that configures it', () => {
  it('the 2050 content registers the scrap components (and the tow, sweep and cover ones) and the commands; a Zero Hour-shaped ruleset registers none', () => {
    const real = partsU2050(compileContent(rulesetFromFiles(loadU2050Files())));
    expect(real.factories?.map((f) => f.type)).toEqual(expect.arrayContaining(['wreck', 'wreckOnDeath', 'scrapGather', 'scrapKits', 'wreckTow', 'scrapSweep', 'wreckCover']));
    expect(real.bind).toBeDefined();
    const zh = partsU2050(compileContent(glaRuleset()));
    expect(zh.factories?.map((f) => f.type)).not.toEqual(expect.arrayContaining(['wreck']));
    expect(zh.factories?.some((f) => ['wreck', 'wreckOnDeath', 'scrapGather', 'scrapKits', 'wreckTow', 'scrapSweep', 'wreckCover'].includes(f.type))).toBe(false);
    expect(zh.bind).toBeUndefined();
  });

  it('a Zero Hour object that dies leaves no wreck and the world holds only what it held', () => {
    const g = glaWorld();
    const ranger = g.spawn('fx.Ranger', 2, 300, 300);
    g.spawn('fx.Ranger', 1, 900, 900);
    const before = g.world.objects().length;
    ranger.slots.body?.kill();
    g.step(3);
    expect(g.world.objects().filter((o) => o.template.id.includes('Wreck'))).toEqual([]);
    expect(g.world.objects().length).toBeLessThanOrEqual(before);
    expect(g.world.players.every((p) => (p.scrap ?? 0) === 0)).toBe(true);
  });
});

describe('what leaves a wreck', () => {
  it('a destroyed vehicle leaves a neutral wreck at its place with a quarter of its cost in scrap', () => {
    const g = u2050World(1);
    const rattler = g.make('u2050.Rattler', FRAY, 500, 500);
    kill(g, rattler);
    const w = wrecks(g);
    expect(w).toHaveLength(1);
    expect(w[0]?.owner).toBe(0);
    expect([w[0]?.pos.x, w[0]?.pos.y]).toEqual([500, 500]);
    expect(wreckOf(w[0] as SimObject)?.scrap).toBe(118); // a quarter of the Rattler's 475, rounded down
  });

  it('a destroyed structure leaves one too; infantry and a structure still being built leave none', () => {
    const g = u2050World(1);
    kill(g, g.make('u2050.Depot', ARGENT, 800, 800));
    expect(wrecks(g)).toHaveLength(1);
    kill(g, g.make('u2050.Tinker', FRAY, 300, 300));
    expect(wrecks(g)).toHaveLength(1);
    const site = g.world.create('u2050.Depot', ARGENT, { x: 1500, y: 800, z: 0 }, 0, { underConstruction: true });
    kill(g, site);
    expect(wrecks(g)).toHaveLength(1);
  });

  it('every wreck lives between 90 and 120 seconds, by its object id, and is then removed', () => {
    const g = u2050World(1);
    for (let i = 0; i < 5; i++) kill(g, g.make('u2050.Rattler', FRAY, 200 + 100 * i, 500));
    const w = wrecks(g);
    expect(w).toHaveLength(5);
    const born = g.world.tick;
    for (const o of w) {
      const life = ((wreckOf(o) as unknown as { expireTick: number }).expireTick - born) / 30;
      expect(life).toBeGreaterThan(89);
      expect(life).toBeLessThan(121);
    }
    expect(new Set(w.map((o) => (wreckOf(o) as unknown as { expireTick: number }).expireTick)).size).toBeGreaterThan(1);
    g.run(3700);
    expect(wrecks(g)).toHaveLength(0);
  }, 120_000);

  it('a wreck battered below a quarter of its health breaks and is removed with its scrap', () => {
    const g = u2050World(1);
    kill(g, g.make('u2050.Rattler', FRAY, 500, 500));
    const w = wrecks(g)[0] as SimObject;
    const body = w.slots.body as NonNullable<SimObject['slots']['body']>;
    body.health = body.maxHealth * 0.3;
    g.run(40);
    expect(wrecks(g)).toHaveLength(1);
    body.health = body.maxHealth * 0.2;
    g.run(40);
    expect(wrecks(g)).toHaveLength(0);
  });
});

describe('gathering and kits', () => {
  it('a Tinker ordered to a wreck takes 20 scrap a second into its player\'s scrap and the empty wreck goes', () => {
    const g = u2050World(1);
    const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
    kill(g, g.make('u2050.Ram', KILN, 620, 500));
    const w = wrecks(g)[0] as SimObject;
    expect(wreckOf(w)?.scrap).toBe(157);
    g.world.enqueue({ type: 'gatherScrap', player: FRAY, objects: [tinker.id], target: w.id });
    g.run(30 * 20);
    expect(g.world.players[FRAY]?.scrap).toBe(157);
    expect(wrecks(g)).toHaveLength(0);
  });

  it('salvaging a wreck of another faction also pays Fray half the scrap in money (floored per take), and only to Fray', () => {
    const g = u2050World(1);
    const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
    kill(g, g.make('u2050.Ram', KILN, 620, 500));
    const w = wrecks(g)[0] as SimObject;
    const fray0 = g.world.players[FRAY]?.money ?? 0;
    const kiln0 = g.world.players[KILN]?.money ?? 0;
    g.world.enqueue({ type: 'gatherScrap', player: FRAY, objects: [tinker.id], target: w.id });
    g.run(30 * 20);
    // 157 scrap = seven takes of 20 (10 money each) and a take of 17 (8): 78 money
    expect(g.world.players[FRAY]?.scrap).toBe(157);
    expect((g.world.players[FRAY]?.money ?? 0) - fray0).toBe(78);
    expect((g.world.players[KILN]?.money ?? 0) - kiln0).toBe(0);
  });

  it('a kit costs its scrap, fits at once where the unit stands, and is refused for want of scrap or a second time', () => {
    const g = u2050World(1);
    const rattler = g.make('u2050.Rattler', FRAY, 400, 400);
    const kit = 'u2050.Upgrade_WeldRig';
    g.world.enqueue({ type: 'fitKit', player: FRAY, objects: [rattler.id], kit });
    g.run(2);
    expect(rattler.upgrades.has(kit)).toBe(false); // no scrap: refused
    (g.world.players[FRAY] as { scrap?: number }).scrap = 100;
    g.world.enqueue({ type: 'fitKit', player: FRAY, objects: [rattler.id], kit });
    g.run(2);
    expect(rattler.upgrades.has(kit)).toBe(false); // scrap, but no Chop Shop or War Rig within 150: refused (FI-5f)
    expect(g.world.players[FRAY]?.scrap).toBe(100);
    g.make('u2050.ChopShop', FRAY, 400, 520); // 120 away: fits
    g.world.enqueue({ type: 'fitKit', player: FRAY, objects: [rattler.id], kit });
    g.run(2);
    expect(rattler.upgrades.has(kit)).toBe(true);
    expect(g.world.players[FRAY]?.scrap).toBe(20); // the Weld Rig is 80 scrap
    expect(rattler.slots.body?.maxHealth).toBe(220); // the Weld Rig adds no health (the Plating Kit did)
    expect([rattler.pos.x, rattler.pos.y]).toEqual([400, 400]);
    g.world.enqueue({ type: 'fitKit', player: FRAY, objects: [rattler.id], kit });
    g.run(2);
    expect(g.world.players[FRAY]?.scrap).toBe(20);
    // a kit the unit does not take (the Plow is the Magpie's) is refused too
    (g.world.players[FRAY] as { scrap?: number }).scrap = 500;
    g.world.enqueue({ type: 'fitKit', player: FRAY, objects: [rattler.id], kit: 'u2050.Upgrade_Plow' });
    g.run(2);
    expect(rattler.upgrades.has('u2050.Upgrade_Plow')).toBe(false);
    expect(g.world.players[FRAY]?.scrap).toBe(500);
  });

  it('an idle computer player\'s Tinker takes a wreck within reach by itself; a person\'s does not', () => {
    const g = u2050World(1);
    g.world.players[FRAY]!.type = 'computer';
    const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
    kill(g, g.make('u2050.Ram', KILN, 640, 500));
    g.run(30 * 15);
    expect(g.world.players[FRAY]?.scrap).toBe(157);
    expect(tinker.slots.body?.health).toBeGreaterThan(0);
    const h = u2050World(1);
    h.make('u2050.Tinker', FRAY, 560, 500);
    kill(h, h.make('u2050.Ram', KILN, 640, 500));
    h.run(30 * 15);
    expect(h.world.players[FRAY]?.scrap ?? 0).toBe(0);
  });
});

describe('towing a wreck (FI-5f)', () => {
  const DEFENSIVE = 'u2050.Upgrade_GeneralGhostCell';
  it('a Tinker tows a wreck only under Defensive; the wreck hangs behind it, keeps its rot timer, and is set down where it hangs', () => {
    const g = u2050World(1);
    const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
    kill(g, g.make('u2050.Ram', KILN, 620, 500));
    const w = wrecks(g)[0] as SimObject;
    const expire0 = wreckOf(w)?.expireTick;
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tinker.id], target: w.id });
    g.run(60);
    expect(wreckOf(w)?.towedBy).toBe(0); // no Defensive grant: refused
    g.world.players[FRAY]?.upgrades.add(DEFENSIVE);
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tinker.id], target: w.id });
    g.run(120);
    expect(wreckOf(w)?.towedBy).toBe(tinker.id);
    g.world.enqueue({ type: 'move', player: FRAY, objects: [tinker.id], to: { x: 900, y: 500 } });
    g.run(150);
    expect(Math.hypot(w.pos.x - tinker.pos.x, w.pos.y - tinker.pos.y)).toBeLessThan(60);
    expect(tinker.pos.x).toBeGreaterThan(600);
    g.world.enqueue({ type: 'releaseWreck', player: FRAY, objects: [tinker.id] });
    g.run(5);
    expect(wreckOf(w)?.towedBy).toBe(0);
    expect(wreckOf(w)?.expireTick).toBe(expire0); // solar.io: the old rot timer, no restart on set-down
  });
});

describe('a wall of wrecks (FI-5g G4): a set-down wreck is the owner\'s to leave standing', () => {
  const DEFENSIVE = 'u2050.Upgrade_GeneralGhostCell';
  it('releaseWreck records the owner on the wreck; an idle computer Tinker leaves its own wall alone until the last 30 s of its life, then takes it', () => {
    const g = u2050World(1);
    g.world.players[FRAY]!.type = 'computer';
    g.world.players[FRAY]!.upgrades.add(DEFENSIVE);
    const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
    kill(g, g.make('u2050.Ram', KILN, 620, 500));
    const w = wrecks(g)[0] as SimObject;
    const body = wreckOf(w) as NonNullable<ReturnType<typeof wreckOf>>;
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [tinker.id], target: w.id });
    g.run(120);
    expect(body.towedBy).toBe(tinker.id);
    expect(body.setDownBy).toBe(0); // a wreck being towed is not yet a wall
    g.world.enqueue({ type: 'move', player: FRAY, objects: [tinker.id], to: { x: 900, y: 500 } });
    g.run(150);
    g.world.enqueue({ type: 'releaseWreck', player: FRAY, objects: [tinker.id] });
    g.run(5);
    expect(body.towedBy).toBe(0);
    expect(body.setDownBy).toBe(FRAY);
    const scrap = body.scrap;
    const held = g.world.players[FRAY]?.scrap ?? 0;
    expect(scrap).toBeGreaterThan(0);
    g.run(30 * 20); // twenty seconds, the Tinker idle beside its wall: it does not take it
    expect(body.scrap).toBe(scrap);
    expect(g.world.players[FRAY]?.scrap ?? 0).toBe(held);
    // the last 30 seconds of its life: the Tinker takes the wall after all, before it rots
    g.run(Math.max(0, body.expireTick - g.world.tick - 29 * 30));
    g.run(30 * 15);
    expect(body.scrap).toBe(0);
    expect(g.world.players[FRAY]?.scrap).toBe(held + scrap);
  });
});

describe('the snapshot', () => {
  it('carries the player\'s scrap in the player block (version 10)', () => {
    const g = u2050World(1);
    (g.world.players[FRAY] as { scrap?: number }).scrap = 123;
    const snap = decodeSnapshot(encodeSnapshot(g.world));
    expect(snap.players[FRAY]?.scrap).toBe(123);
    expect(snap.players[ARGENT]?.scrap).toBe(0);
  });

  it('scrap moves the world hash only while it is held', () => {
    const a = u2050World(1);
    const b = u2050World(1);
    expect(a.world.hash()).toBe(b.world.hash());
    (b.world.players[FRAY] as { scrap?: number }).scrap = 1;
    expect(b.world.hash()).not.toBe(a.world.hash());
    (b.world.players[FRAY] as { scrap?: number }).scrap = 0;
    expect(b.world.hash()).toBe(a.world.hash());
  });
});

describe('the dead template (wreck art, snapshot version 11)', () => {
  const deadOf = (snap: ReturnType<typeof decodeSnapshot>, id: number): string | null => {
    const i = Array.from(snap.id).indexOf(id);
    const slot = snap.deadTemplate?.[i] ?? 0;
    return slot === 0 ? null : snap.templateTable[slot - 1] ?? null;
  };

  it('a wreck remembers which vehicle and which structure died, and the snapshot names it', () => {
    const g = u2050World(1);
    kill(g, g.make('u2050.Rattler', FRAY, 500, 500));
    kill(g, g.make('u2050.Depot', ARGENT, 900, 900));
    const [a, b] = wrecks(g);
    expect([wreckOf(a as SimObject)?.deadTemplate, wreckOf(b as SimObject)?.deadTemplate]).toEqual(['u2050.Rattler', 'u2050.Depot']);
    const snap = decodeSnapshot(encodeSnapshot(g.world));
    expect(deadOf(snap, (a as SimObject).id)).toBe('u2050.Rattler');
    expect(deadOf(snap, (b as SimObject).id)).toBe('u2050.Depot');
    expect([snap.deadOwner?.[Array.from(snap.id).indexOf((a as SimObject).id)], snap.deadOwner?.[Array.from(snap.id).indexOf((b as SimObject).id)]]).toEqual([FRAY, ARGENT]);
  });

  it('nothing else carries one, and a wreck with no recorded template sends none (the old-save case)', () => {
    const g = u2050World(1);
    const tinker = g.make('u2050.Tinker', FRAY, 300, 300);
    kill(g, g.make('u2050.Rattler', FRAY, 500, 500));
    const w = wrecks(g)[0] as SimObject;
    (wreckOf(w) as { deadTemplate: string | null }).deadTemplate = null;
    const snap = decodeSnapshot(encodeSnapshot(g.world));
    expect(deadOf(snap, w.id)).toBeNull();
    expect(deadOf(snap, tinker.id)).toBeNull();
  });

  it('is logic state since FI-6c-10: a wreck that lost it hashes differently', () => {
    const a = u2050World(1);
    const b = u2050World(1);
    kill(a, a.make('u2050.Rattler', FRAY, 500, 500));
    kill(b, b.make('u2050.Rattler', FRAY, 500, 500));
    expect(a.world.hash()).toBe(b.world.hash());
    (wreckOf(wrecks(b)[0] as SimObject) as { deadTemplate: string | null }).deadTemplate = null;
    expect(a.world.hash()).not.toBe(b.world.hash());
  });
});
