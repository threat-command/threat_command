// Snapshot encode and decode (plan 5.9, D6). Layout: src/snapshot/layout.ts.
import { describe, expect, it } from 'vitest';
import { CONDITION_WORDS, conditionBit } from '@threat-command/packs/sim';
import { SNAPSHOT_FLAG_AIRBORNE, SNAPSHOT_FLAG_CONTAINED, SNAPSHOT_FLAG_DEAD, SNAPSHOT_FLAG_SELECTABLE, SNAPSHOT_FLAG_UNDERPOWERED, createSnapshotDecoder, createSnapshotEncoder, decodeSnapshot, encodeSnapshot, setCondition } from '../../src';
import { utf8Decode, utf8Encode } from '../../src/snapshot/layout';
import { miniSim } from '../fixtures/miniSim';

function sim() {
  const s = miniSim();
  const a = s.spawn('fx.Crusader', 1, 100.5, 200.25, 0.75);
  const b = s.spawn('fx.Overlord', 2, 300, 400, -1);
  const h = s.spawn('fx.Comanche', 1, 500, 600);
  return { s, a, b, h };
}

describe('snapshot round trip', () => {
  it('carries every field of every object, in id order', () => {
    const { s, a, b, h } = sim();
    s.world.step();
    setCondition(a.conditions, 'moving');
    setCondition(b.conditions, 'damaged');
    const snap = decodeSnapshot(encodeSnapshot(s.world));
    expect(snap.tick).toBe(1);
    expect(snap.count).toBe(3);
    expect([...snap.id]).toEqual([a.id, b.id, h.id]);
    expect([...snap.owner]).toEqual([1, 2, 1]);
    expect(snap.templateTable).toEqual(['fx.Crusader', 'fx.Overlord', 'fx.Comanche']);
    expect([...snap.template]).toEqual([0, 1, 2]);
    expect([...snap.pos.slice(0, 3)]).toEqual([100.5, 200.25, 0]);
    expect(snap.yaw[0]).toBeCloseTo(0.75, 6);
    expect(snap.yaw[1]).toBeCloseTo(-1, 6);
    expect([...snap.health]).toEqual([1, 1, 1]);
    expect([...snap.veterancy]).toEqual([0, 0, 0]);
    expect(snap.turretYaw.length).toBe(6);
    expect(snap.turretPitch.length).toBe(6);
    expect(snap.conditions.length).toBe(3 * CONDITION_WORDS);
    expect(((snap.conditions[Math.floor(conditionBit('moving') / 32)] as number) >>> conditionBit('moving') % 32) & 1).toBe(1);
    expect(((snap.conditions[CONDITION_WORDS + Math.floor(conditionBit('damaged') / 32)] as number) >>> conditionBit('damaged') % 32) & 1).toBe(1);
  });

  it('health is a fraction of max, and the dead and airborne flags follow status and layer', () => {
    const { s, a, h } = sim();
    a.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'armorPiercing', deathType: 'normal', amount: 120, weapon: null });
    const snap = decodeSnapshot(encodeSnapshot(s.world));
    expect(snap.health[0]).toBeCloseTo(0.75, 6); // 360 of 480
    expect(snap.flags[0]).toBe(SNAPSHOT_FLAG_SELECTABLE); // alive, on the ground, enabled, not contained
    expect((snap.flags[2] as number) & SNAPSHOT_FLAG_AIRBORNE).toBe(SNAPSHOT_FLAG_AIRBORNE); // the Comanche
    s.world.kill(a.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null });
    const dead = decodeSnapshot(encodeSnapshot(s.world));
    expect(dead.flags[0]).toBe(SNAPSHOT_FLAG_DEAD); // dead objects are not selectable
    void h;
  });

  it('snapshot v3 still carries construction percent, the underpowered and contained flags and one block per player', () => {
    const { s, a, b } = sim();
    a.constructionPercent = 37.5;
    s.world.setDisabled(b, 'underpowered', true);
    b.containedBy = a.id;
    s.world.players[1]!.money = 1234;
    s.world.players[1]!.energyProduction = 7;
    s.world.players[1]!.energyConsumption = 9;
    s.world.players[1]!.brownOut = true;
    s.world.players[2]!.rankLevel = 3;
    s.world.players[2]!.skillPoints = 1600;
    s.world.players[2]!.sciencePurchasePoints = 2;
    const snap = decodeSnapshot(encodeSnapshot(s.world));
    expect([...snap.construction]).toEqual([37.5, -1, -1]);
    expect(snap.flags[1]).toBe(SNAPSHOT_FLAG_UNDERPOWERED | SNAPSHOT_FLAG_CONTAINED); // contained objects are not selectable
    expect(snap.players).toHaveLength(3); // neutral plus two
    expect(snap.players[1]).toEqual({ money: 1234, energyProduction: 7, energyConsumption: 9, brownOut: true, brownoutTier: 0, radar: false, rank: 1, skillPoints: 0, sciencePurchasePoints: 0, defeated: false, color: 1, kind: 'human', difficulty: null, sciences: [], powers: [], publicTimers: [], tunnel: { count: 0, max: 10, ids: [] }, uplinks: [], runs: [], scrap: 0 });
    expect(snap.players[2]).toMatchObject({ rank: 3, skillPoints: 1600, sciencePurchasePoints: 2, brownOut: false });
  });

  it('the brown-out tier (2050 power upkeep) travels in bits 3 and 4 of the player flags and does not disturb the other flags', () => {
    const { s } = sim();
    const p = s.world.players[1]!;
    p.brownOut = true;
    for (const tier of [0, 1, 2, 3] as const) {
      p.brownoutTier = tier;
      const snap = decodeSnapshot(encodeSnapshot(s.world));
      expect(snap.players[1]).toMatchObject({ brownOut: true, brownoutTier: tier, defeated: false });
      expect(snap.players[2]).toMatchObject({ brownoutTier: 0 }); // a player without tiers
    }
  });

  it('an empty world encodes to the 40-byte header, the name table, 32 bytes per player and the extras', () => {
    const s = miniSim();
    const buf = encodeSnapshot(s.world);
    // header 40; the name table is empty (a world on the default game data has no rank and so no science); 3 player blocks of 32; extras of 3 words for each of the three players (no science words)
    // v5 adds two words per player (the tunnel capacity and the occupant count): 3 * 2 more; v7 one more (the uplink count): 3 * 1 more; v13 one more (the running-power count)
    expect(buf.byteLength).toBe(40 + 32 * 3 + (3 + 3 + 3) * 4 + 3 * 2 * 4 + 3 * 1 * 4 + 3 * 1 * 4);
    const snap = decodeSnapshot(buf);
    expect(snap.count).toBe(0);
    expect(snap.templateTable).toEqual([]);
  });

  it('is 80 bytes per object (the layout: 70 since v5, 71 with the v6 supply and gather, v8 idle and v9 heat bytes bring it to 76, v11 dead-template word and owner byte to 79, v12 silence byte to 80) plus the table and the player blocks, and the encode is repeatable', () => {
    const s = miniSim();
    for (let i = 0; i < 500; i++) s.spawn('fx.Crusader', 1, i, i);
    const enc = createSnapshotEncoder();
    enc.encode(s.world); // first snapshot carries the table
    const second = enc.encode(s.world);
    // per object, from layout.ts: id 4 + pos 12 + yaw 4 + turretYaw 8 + turretPitch 8 + conditions 16 + health 4 + template 2 + owner, veterancy, flags 3 + construction 4
    // + sight, stealthOpacity, garrison 3 + disguiseTemplate 2 + disguisePlayer 1 + supply 2 + gather, idle, heat 3 = 76
    const perObject = 80;
    expect(second.byteLength).toBeGreaterThanOrEqual(40 + 32 * 3 + 500 * perObject);
    expect(second.byteLength).toBeLessThanOrEqual(40 + 32 * 3 + 500 * perObject + 200); // the extras words and the array padding
    expect(new Uint8Array(enc.encode(s.world))).toEqual(new Uint8Array(second));
  });

  it('500 objects encode within the 0.5 ms budget on average (generous bound: 5 ms)', () => {
    const s = miniSim();
    for (let i = 0; i < 500; i++) s.spawn('fx.Crusader', 1, i, i);
    const enc = createSnapshotEncoder();
    enc.encode(s.world);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) enc.encode(s.world);
    const per = (performance.now() - t0) / 20;
    expect(per).toBeLessThan(5);
  });
});

describe('template table', () => {
  it('is sent with the first snapshot, omitted while unchanged, and resent when it grows', () => {
    const s = miniSim();
    s.spawn('fx.Crusader', 1, 10, 10);
    const enc = createSnapshotEncoder();
    const dec = createSnapshotDecoder();
    const first = enc.encode(s.world);
    const second = enc.encode(s.world);
    expect(second.byteLength).toBeLessThan(first.byteLength); // no table the second time
    expect(dec.decode(first).templateTable).toEqual(['fx.Crusader']);
    expect(dec.decode(second).templateTable).toEqual(['fx.Crusader']); // remembered
    s.spawn('fx.Overlord', 2, 20, 20);
    const third = enc.encode(s.world);
    expect(third.byteLength).toBeGreaterThan(second.byteLength + 20);
    const snap = dec.decode(third);
    expect(snap.templateTable).toEqual(['fx.Crusader', 'fx.Overlord']);
    expect([...snap.template]).toEqual([0, 1]);
  });

  it('a snapshot without a table needs one seen before', () => {
    const s = miniSim();
    s.spawn('fx.Crusader', 1, 10, 10);
    s.world.players[1]!.sciences.add('fx.Science'); // a name for the name table
    const enc = createSnapshotEncoder();
    enc.encode(s.world);
    const second = enc.encode(s.world);
    expect(() => decodeSnapshot(second)).toThrow(/no template table/);
    expect(() => decodeSnapshot(second, ['fx.Crusader'])).toThrow(/no name table/);
    expect(decodeSnapshot(second, ['fx.Crusader'], enc.names()).templateTable).toEqual(['fx.Crusader']);
  });

  it('alwaysSendTable makes every snapshot self-contained', () => {
    const s = miniSim();
    s.spawn('fx.Crusader', 1, 10, 10);
    const enc = createSnapshotEncoder({ alwaysSendTable: true });
    enc.encode(s.world);
    expect(decodeSnapshot(enc.encode(s.world)).templateTable).toEqual(['fx.Crusader']);
  });

  it('template ids with multi-byte characters survive the round trip', () => {
    for (const text of ['plain', 'zh.Crüsader', 'zh.战车', 'x.\u{1f680}']) expect(utf8Decode(new Uint8Array(utf8Encode(text)), 0, utf8Encode(text).length)).toBe(text);
    expect(utf8Encode('€')).toEqual([0xe2, 0x82, 0xac]);
  });
});

describe('malformed buffers', () => {
  it('rejects a short buffer, a wrong magic and a wrong size', () => {
    const { s } = sim();
    const good = encodeSnapshot(s.world);
    expect(() => decodeSnapshot(new ArrayBuffer(8))).toThrow(/too short/);
    const wrongMagic = good.slice(0);
    new DataView(wrongMagic).setUint32(0, 0xdeadbeef, true);
    expect(() => decodeSnapshot(wrongMagic)).toThrow(/bad magic/);
    expect(() => decodeSnapshot(good.slice(0, good.byteLength - 4))).toThrow(/does not match/);
  });
});
