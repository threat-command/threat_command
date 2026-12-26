// 2050 generals, slice S2, save and load: a player who bought a card science (it grants an upgrade and a science) and so owns an upgrade with a cost effect, `air.rearm` and `mesh.reach`, with
// a unit queued at the modified price, an aircraft mid-reload at the shortened time and a unit that is in the Mesh only because of the wider reach. A checkpoint restores into a fresh world that
// hashes the same and then stays on the same hash every tick. Effects are derived from the upgrades and sciences a player holds, so a save that lost a grant would drift: the omit cases show it.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { jetControlOf } from '../../src/ai/jet';
import { weaponsOf } from '../../src/combat/slots';
import { playerFactor } from '../../src/player/factors';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ARGENT = 1;
const GEN = 'test.Upgrade_General';
const TRAIT = 'test.Upgrade_Trait';
const CARD = 'u2050.Science_TestCard';
const GRANTED = 'u2050.Science_RelayDrop';
type Entry = Record<string, unknown> & { id: string };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];

/** One card on one general's ladder: its upgrade TRAIT carries all three effects, and the card grants TRAIT and the Relay Drop science. The Shade lands in the open to reload, as the Flint does. */
function edit(files: RulesFiles): void {
  const up = (id: string, playerEffects?: unknown): void => {
    entries(files, 'upgrades').push({ id, label: id, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, ...(playerEffects !== undefined ? { playerEffects } : {}), unmapped: [] });
  };
  up(GEN);
  up(TRAIT, { cost: [{ kinds: ['vehicle'], percent: 25 }], factors: { 'air.rearm': 1.33, 'mesh.reach': 1.25 } });
  entries(files, 'sciences').push({
    id: CARD, label: 'Test card', prerequisites: ['u2050.Science_Argent', 'u2050.Science_Rank2'], purchaseCost: 1, grantable: true, excludes: [], grantsUpgrades: [TRAIT], grantsSciences: [GRANTED], unmapped: [],
  });
  entries(files, 'commands').push({ id: 'u2050.Cmd_PromoteTestCard', action: 'purchaseScience', object: null, upgrade: null, specialPower: null, sciences: [CARD], weaponSlot: null, options: [], unmapped: [] });
  entries(files, 'commandSets').push({ id: 'u2050.Set_TestCard', slots: [{ slot: 1, command: 'u2050.Cmd_PromoteTestCard' }], unmapped: [] });
  const argent = entries(files, 'factions').find((f) => f.id === 'u2050.FactionArgent')!;
  argent['generals'] = [{ id: 'test', label: 'Test', upgrade: GEN, purchaseScienceSets: [{ rank: 2, commandSet: 'u2050.Set_TestCard' }] }];
  const objects = entries(files, 'objects') as unknown as { id: string; components: { type: string; config: Record<string, unknown> }[] }[];
  const shade = objects.find((o) => o.id === 'u2050.Shade')!;
  Object.assign(shade.components.find((c) => c.type === 'ai.jet')!.config, { fieldLanding: true, roughField: true });
}

const SEED = 9;
const fresh = (): U2050World => u2050World(SEED, edit, 300);
const ctl = (o: SimObject) => jetControlOf(o)!;
const reloadTime = (o: SimObject): number => (ctl(o) as unknown as { reloadTime: number }).reloadTime;
const meshOn = (o: SimObject): boolean => (weaponsOf(o)?.bonusConditions() ?? []).includes('mesh');
const snapshot = (w: U2050World) => JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;

/** The scene, run to a tick where the Shade is mid-reload on the ground, the Longbow is in production, and the Longbow beside the Kite is in the Mesh. */
function scene() {
  const w = fresh();
  w.world.services.economy.addPlayerUpgrade(ARGENT, GEN);
  w.make('u2050.FusionPlant', ARGENT, 700, 700);
  const hub = w.make('u2050.CommandHub', ARGENT, 900, 300);
  w.make('u2050.OpsCenter', ARGENT, 900, 700);
  const foundry = w.make('u2050.Foundry', ARGENT, 1100, 700);
  w.make('u2050.Kite', ARGENT, 1350, 300); // 450 from the Hub: joined only with mesh.reach 1.25
  const beside = w.make('u2050.Longbow', ARGENT, 1350, 420);
  const shade = w.make('u2050.Shade', ARGENT, 200, 200, 100);
  shade.layer = 'air';
  ctl(shade).allowAir = true;
  w.run(3);
  // the card is bought as a player buys it
  w.world.enqueue({ type: 'debug.addSkillPoints', player: ARGENT, to: ARGENT, amount: 4000 } as never);
  w.run(5);
  w.world.enqueue({ type: 'purchaseScience', player: ARGENT, science: CARD } as never);
  w.run(2);
  const player = w.world.players[ARGENT]!;
  const money = player.money;
  w.world.enqueue({ type: 'train', player: ARGENT, objects: [foundry.id], template: 'u2050.Longbow', count: 1 } as never);
  w.run(2);
  expect(money - player.money, 'the queued Longbow was paid at the modified price: 1350 + 25 percent').toBe(1687);
  for (const slot of ['primary', 'secondary', 'tertiary'] as const) weaponsOf(shade)?.setClipPercentFull(slot, 0, true);
  expect(w.until(() => ctl(shade).isFieldLanded(), 800)).toBe(true);
  w.run(40);
  return { w, hub, foundry, beside, shade, player };
}

describe('a save of a player with a granted upgrade whose effects are in use', () => {
  it('the scene holds what the test is about: the grants, the three effects at work, a unit in production', () => {
    const { w, beside, shade, player, foundry } = scene();
    expect(player.upgrades.has(TRAIT)).toBe(true);
    expect(player.sciences.has(GRANTED)).toBe(true);
    expect(playerFactor(w.world, ARGENT, 'air.rearm')).toBe(1.33);
    expect(playerFactor(w.world, ARGENT, 'mesh.reach')).toBe(1.25);
    expect(meshOn(beside), 'in the Mesh only through the wider reach').toBe(true);
    expect(ctl(shade).isFieldLanded() && !ctl(shade).isFieldRising(), 'mid-reload').toBe(true);
    expect(reloadTime(shade), 'the rough-field reload, a quarter shorter').toBe(Math.floor((weaponsOf(shade)!.clipReloadTicks('primary') * 4) / 1.33));
    expect(w.world.objects().some((o: SimObject) => o.id === foundry.id)).toBe(true);
  });

  it('a restored world has the same hash and the same hash on every one of the next 700 ticks', () => {
    const { w, beside, shade } = scene();
    const saved = snapshot(w);
    const b = fresh();
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(w.world.hash());
    const restoredPlayer = b.world.players[ARGENT]!;
    expect(restoredPlayer.upgrades.has(TRAIT)).toBe(true);
    expect(restoredPlayer.sciences.has(CARD)).toBe(true);
    expect(restoredPlayer.sciences.has(GRANTED)).toBe(true);
    expect(playerFactor(b.world, ARGENT, 'air.rearm')).toBe(1.33);
    expect(playerFactor(b.world, ARGENT, 'mesh.reach')).toBe(1.25);
    const sameObject = (id: number): SimObject => b.world.objects().find((o: SimObject) => o.id === id) as SimObject;
    expect(meshOn(sameObject(beside.id))).toBe(true);
    expect(reloadTime(sameObject(shade.id))).toBe(reloadTime(shade));
    const longbowsBefore = w.world.objects().filter((o: SimObject) => o.template.id === 'u2050.Longbow').length;
    for (let i = 0; i < 700; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash(), `tick ${w.world.tick}`).toBe(w.world.hash());
    }
    expect(w.world.objects().filter((o: SimObject) => o.template.id === 'u2050.Longbow').length, 'the queued Longbow came out, in both').toBe(longbowsBefore + 1);
    expect(weaponsOf(shade)!.ammoOf('primary').remaining, 'the Shade finished its reload').toBeGreaterThan(0);
  });

  it('a save that lost the granted upgrade or the granted science does not restore', () => {
    const { w } = scene();
    const isPlayer = (v: object): boolean => 'upgrades' in v && 'sciences' in v && 'rankLevel' in v;
    for (const field of ['upgrades', 'sciences']) {
      const cp = JSON.parse(JSON.stringify(w.world.checkpoint({ omit: { match: isPlayer, field } }))) as ReturnType<typeof w.world.checkpoint>;
      const b = fresh();
      expect(() => b.world.restore(cp as never), field).toThrow(); // the player block is incomplete (or, were it whole, the restored hash would differ)
    }
  });

  it('a save does not carry on in a world built from content without the effects: it is refused, or the hash drifts', () => {
    const { w } = scene();
    const saved = snapshot(w);
    const b = u2050World(SEED, (files) => {
      edit(files);
      for (const u of entries(files, 'upgrades')) delete u['playerEffects']; // the same pack, with the effects dropped from the upgrade
    }, 300);
    let caught = false;
    try {
      b.world.restore(saved as never);
      for (let i = 0; i < 700 && !caught; i++) {
        w.run(1);
        b.run(1);
        caught = b.world.hash() !== w.world.hash();
      }
    } catch {
      caught = true;
    }
    expect(caught).toBe(true);
  });

  it('a world that loses the upgrade after the restore drifts from the original: the hash comparison would catch it', () => {
    const { w, shade } = scene();
    const b = fresh();
    b.world.restore(snapshot(w) as never);
    expect(b.world.hash()).toBe(w.world.hash());
    b.world.players[ARGENT]!.upgrades.delete(TRAIT);
    expect(b.world.hash()).not.toBe(w.world.hash());
    // and what the effects did is gone from it too: with no air.rearm the next reload is the stock time
    expect(playerFactor(b.world, ARGENT, 'air.rearm')).toBe(1);
    expect(reloadTime(shade)).toBeLessThan(weaponsOf(shade)!.clipReloadTicks('primary') * 4);
  });
});
