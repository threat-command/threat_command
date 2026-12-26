// A wreck (2050, `u2050.Wreck`: neutral, 300 health, gone below 25 %) can be shot down by an attack order from anyone, the way the client sends it for Ctrl + click (`attackObject` on the wreck), and is
// never picked as a target by a unit on its own. Every wreck here is left by a real kill: a vehicle takes lethal damage from a weapon and the death path makes the wreck, as in play. The units and
// defences come from the shipped rules: every object whose first weapon set holds a weapon that hurts and can aim at the ground or a structure is ordered at a wreck; the ones that cannot bring one
// down are named below with the reason, and the list is asserted.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { wreckOf } from '../../src/scrap';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const ME = 1;
const ALLY = 2;
const FOE = 3;

const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionFray', color: 1, money: 100000, relations: [{ with: 2, relation: 'allies' }, { with: 3, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionArgent', color: 3, money: 100000 },
];

interface W { id: string; damage: { primary: number; type: string }; targets: string[]; range: number; minRange: number }
interface O { id: string; category: string; weaponSets: { key: string; weapons: { ref: string }[] }[] }
const files = loadU2050Files();
const weapons = new Map((files.weapons?.entries as W[]).map((w) => [w.id, w]));
const objects = files.objects?.entries as O[];

const firstSet = (o: O): W[] => (o.weaponSets.find((s) => s.key === '')?.weapons ?? []).map((w) => weapons.get(w.ref)!);
/** The weapons of the object's first weapon set that hurt and can aim at the ground or a structure. */
const groundWeapons = (o: O): W[] => firstSet(o).filter((w) => w.damage.primary > 0 && w.damage.type !== 'healing' && (w.targets.includes('ground') || w.targets.includes('structure')));
const ARMED = objects.filter((o) => o.category !== 'support' && groundWeapons(o).length > 0).map((o) => o.id).sort();

/** Armed things the order cannot be tried on, and why. Asserted against the rules below. */
const NO_GROUND_AIM: Record<string, string> = {
  'u2050.Lien': 'its drain weapon does 0 damage (it only feeds the grid from a structure), so it cannot bring a wreck down',
  'u2050.LocustGnat': 'a support helper made by Locust Run, not orderable (it takes no order and fires only at the points of its line)',
  'u2050.Lumen': 'anti-air only (targets the airborne)',
  'u2050.Packet': 'anti-air only (targets the airborne)',
  'u2050.Phalanx': 'its hammer targets vehicles, and a wreck is a structure',
  'u2050.RelayPylon': 'its first weapon set is empty: the Live Mesh weapon comes with the Defensive upgrade (a defence of the same kind as the Sentinel, which is in the table)',
  'u2050.ShadeMunition': 'a support helper made by the Shade, not orderable',
  'u2050.StrikeCorridorStriker': 'a support helper made by the Strike Corridor, not orderable (it takes no order and bombs only the points of its line)',
  'u2050.SwarmDrone': 'a support helper made by the Conductor, not orderable',
};

/** Armed things that take the order and still cannot bring a wreck down, with the reason. Each is ordered at a wreck below and the reason is checked. */
const CANNOT: Record<string, string> = {
  'u2050.CommandHub': 'it has no ai.basic: nothing fires its Tap Cannon on an order, at a wreck or at an enemy Depot',
  'u2050.Ripper': 'melee does 0 % to Armor_Structure, which the wreck wears',
  'u2050.Shrike': 'autoReload is no: its clip never refills, and the clip does less than the 225 damage that breaks a wreck',
  'u2050.Trojan': 'a suicide weapon of 1 damage: the Trojan is gone at the first order and the wreck is untouched',
};

/** A real kill: a vehicle of `former` takes lethal damage from a weapon of `killerPlayer` and leaves a wreck where it stood. */
function wreckBy(g: U2050World, former: number, killerPlayer: number, x: number, y: number): SimObject {
  const dead = g.make('u2050.Anvil', former, x, y);
  const killer = g.make('u2050.Rattler', killerPlayer, x - 30, y + 400);
  g.world.damage(dead.id, { source: killer.id, sourcePlayer: killerPlayer, damageType: 'armorPiercing', deathType: 'normal', amount: 1e6, weapon: 'u2050.Weapon_ScrapAutocannon' } as never);
  g.run(3);
  g.world.destroy(killer.id);
  const w = g.world.objects().find((o: SimObject) => o.template.id === 'u2050.Wreck' && Math.abs(o.pos.x - x) < 1 && Math.abs(o.pos.y - y) < 1);
  expect(w, 'the kill left a wreck').toBeDefined();
  return w as SimObject;
}

/** The real wreck lives 90 to 120 s; the rules of the table give it a very long life so a wreck that is gone was shot down and did not time out. */
const longLife = (f: RulesFiles): void => {
  for (const e of f.objects!.entries as { id: string; components: { type: string; config: Record<string, number> }[] }[]) {
    if (e.id === 'u2050.Wreck') for (const c of e.components) if (c.type === 'wreck') { c.config['lifetimeSeconds'] = 100000; c.config['lifetimeSpanSeconds'] = 0; }
  }
};
const world = (edit?: (f: RulesFiles) => void): U2050World => u2050World(1, (f) => { edit?.(f); }, 400, undefined, PLAYERS);

const TICKS = 6000; // 200 s

/** `templateId` of player ME ordered at a wreck of the Argent (or at an Argent Depot), the order given again every 10 s while the target stands, as a player does: a jet that spends its clip flies home and waits for the next order. */
function order(templateId: string, at: 'wreck' | 'depot'): { destroyed: boolean; health: number; unitGone: boolean; rejected: number } {
  const g = world(longLife);
  g.make('u2050.FusionPlant', ME, 150, 1400); // defences are offline without power
  g.make('u2050.Airstrip', ME, 200, 1000); // where the jets reload
  g.make('u2050.FlightDeck', ME, 200, 1200);
  (g.world.players[ME] as { scrap?: number }).scrap = 100000; // the Fray's Sling pays scrap for every shot
  const target = at === 'wreck' ? wreckBy(g, FOE, ME, 1000, 1000) : g.make('u2050.Depot', FOE, 1000, 1000);
  const w = groundWeapons(objects.find((x) => x.id === templateId)!)[0]!;
  const dist = w.minRange > 0 ? (w.minRange + w.range) / 2 : Math.min(w.range * 0.6, 110);
  const unit = g.make(templateId, ME, 1000 - dist, 1000);
  const before = g.events.length;
  let done = false;
  for (let t = 0; t < TICKS && !done && g.world.get(unit.id) !== undefined; t += 300) {
    g.world.enqueue({ type: 'attackObject', player: ME, objects: [unit.id], target: target.id });
    done = g.until(() => g.world.get(target.id) === undefined, 300);
  }
  return {
    destroyed: done, health: g.world.get(target.id)?.slots.body?.health ?? 0, unitGone: g.world.get(unit.id) === undefined,
    rejected: g.events.slice(before).filter((e) => e.type === 'commandRejected').length,
  };
}

describe('the derivation', () => {
  it('the armed units and defences are 62 objects of the rules (the map cannon and the drone tower are armed and fire for their holder), and the ones left out are the seven named with a reason', () => {
    const withWeapons = objects.filter((o) => o.weaponSets.some((s) => s.weapons.length > 0)).map((o) => o.id);
    expect(withWeapons.filter((id) => !ARMED.includes(id)).sort()).toEqual(Object.keys(NO_GROUND_AIM).sort());
    expect(ARMED).toHaveLength(62); // generals-null: the Null generals' armed machines joined (+1 over the merge's 61; the Lien is unarmed against the ground, see NO_GROUND_AIM); merge of the Kiln and Fray generals tracks (59 on the Kiln track, 58 on the Fray track): the Writ joined on main (+1); // K8 to K10: the Crucible, the Stoker and the Cinder
    expect(ARMED).toContain('u2050.Writ');
    expect(ARMED).toContain('u2050.Bison');
    expect(ARMED).toContain('u2050.Blockhouse');
    expect(ARMED).toContain('u2050.Stratos'); // the one armed aircraft, and the loop below exercises it: it has no CANNOT entry
    expect(CANNOT['u2050.Stratos']).toBeUndefined();
    expect(ARMED).toContain('u2050.obj.MisfireCannon');
    expect(ARMED).toContain('u2050.obj.DroneTower');
    for (const id of Object.keys(CANNOT)) expect(ARMED).toContain(id);
  });

  it('the named exceptions hold in the rules: the wreck wears Armor_Structure (poison 0, melee 0), Shrike never reloads, the Hub has no AI, the Trojan\'s weapon does 1', () => {
    const armors = files.armors?.entries as { id: string; damagePercent: Record<string, number> }[];
    const structure = armors.find((a) => a.id === 'u2050.Armor_Structure')!;
    expect(structure.damagePercent['poison']).toBe(0);
    expect(structure.damagePercent['melee']).toBe(0);
    const wreck = objects.find((o) => o.id === 'u2050.Wreck') as unknown as { armorSets: { armor: string }[] };
    expect(wreck.armorSets.map((a) => a.armor)).toEqual(['u2050.Armor_Structure']);
    expect((weapons.get('u2050.Weapon_ShrikeMissile') as unknown as { autoReload: string }).autoReload).toBe('no');
    const hub = objects.find((o) => o.id === 'u2050.CommandHub') as unknown as { components: { type: string }[] };
    expect(hub.components.map((c) => c.type)).not.toContain('ai.basic');
    expect(weapons.get('u2050.Weapon_TrojanDetonate')!.damage.primary).toBe(1);
  });
});

describe('every armed 2050 unit and defence, ordered at a wreck from a real kill, destroys it', () => {
  for (const id of ARMED) {
    if (CANNOT[id] !== undefined) continue;
    it(`${id}`, () => {
      const r = order(id, 'wreck');
      expect(r.rejected).toBe(0);
      expect(r.destroyed).toBe(true);
    });
  }
});

describe('the exceptions: ordered at a wreck, each leaves it standing for the reason given', () => {
  it('CommandHub: nothing happens to a wreck, and nothing happens to an enemy Depot either', () => {
    expect(order('u2050.CommandHub', 'wreck').health).toBe(300);
    expect(order('u2050.CommandHub', 'depot').health).toBe(1100);
  });

  it('Ripper (melee): the wreck takes exactly nothing. The Mire is no longer here: its corroding spray (2026-12-14) eats a wreck as it eats a structure, so the loop above covers it', () => {
    expect(order('u2050.Ripper', 'wreck')).toMatchObject({ destroyed: false, health: 300 });
    expect(CANNOT['u2050.Mire']).toBeUndefined();
  });

  it('Shrike: it hurts the wreck with its clip, then has nothing left; the wreck stands above the 75 health at which it breaks', () => {
    const r = order('u2050.Shrike', 'wreck');
    expect(r.destroyed).toBe(false);
    expect(r.health).toBeLessThan(300);
    expect(r.health).toBeGreaterThan(75);
  });

  it('Trojan: the unit goes off at the first order and the wreck is untouched', () => {
    expect(order('u2050.Trojan', 'wreck')).toMatchObject({ destroyed: false, unitGone: true });
  });
});

describe('a wreck can be destroyed by anyone: left by an enemy, by the attacker\'s own side or by an ally', () => {
  // the wreck of a vehicle of `former`, killed by an enemy of it, and shot at by a Rattler of `shooter`
  const CASES: [string, number, number][] = [];
  for (const [fname, former] of [['an enemy', FOE], ['the attacker\'s own side', ME], ['an ally of the attacker', ALLY]] as const) {
    for (const [sname, shooter] of [['an enemy', FOE], ['its own side', ME], ['an ally', ALLY]] as const) {
      if (fname === 'an enemy' && sname === 'an enemy') continue; // shooter FOE with a wreck of FOE: the "own side" case below, from the other player
      void sname;
      CASES.push([`${fname}'s wreck, shot by player ${shooter}`, former, shooter]);
    }
  }
  for (const [name, former, shooter] of CASES) {
    it(`${name} (wreck left by player ${former})`, () => {
      const g = world();
      const killer = former === FOE ? ME : FOE;
      const w = wreckBy(g, former, killer, 700, 700);
      const gun = g.make('u2050.Rattler', shooter, 660, 700);
      g.world.enqueue({ type: 'attackObject', player: shooter, objects: [gun.id], target: w.id });
      g.run(900);
      expect(g.world.get(w.id)).toBeUndefined();
    });
  }
});

describe('a wreck is never picked as a target by a unit on its own', () => {
  const standing = (g: U2050World, w: SimObject): number => g.world.get(w.id)?.slots.body?.health ?? -1;

  it('idle armed units of every side (and a defence) beside it leave it alone', () => {
    const g = world();
    g.make('u2050.FusionPlant', ME, 150, 1400);
    const w = wreckBy(g, FOE, ME, 700, 700);
    for (const [owner, x] of [[ME, 640], [ALLY, 760], [FOE, 700]] as const) g.make('u2050.Rattler', owner, x, owner === FOE ? 640 : 700);
    g.make('u2050.Blockhouse', ME, 700, 780);
    g.run(900);
    expect(standing(g, w)).toBe(300);
  });

  it('a unit sent by attack-move past it passes by without shooting it', () => {
    const g = world();
    const w = wreckBy(g, FOE, ME, 700, 700);
    const rat = g.make('u2050.Rattler', ME, 600, 700);
    g.world.enqueue({ type: 'attackMove', player: ME, objects: [rat.id], to: { x: 800, y: 700 } });
    g.run(600);
    expect(rat.pos.x).toBeGreaterThan(780);
    expect(standing(g, w)).toBe(300);
  });

  it('guarding the spot, the zone and a friend that stands beside it leaves it alone', () => {
    const g = world();
    const w = wreckBy(g, FOE, ME, 700, 700);
    const a = g.make('u2050.Rattler', ME, 660, 700);
    const b = g.make('u2050.Rattler', ME, 740, 700);
    const c = g.make('u2050.Rattler', ME, 700, 660);
    const friend = g.make('u2050.Rattler', ME, 700, 740);
    g.world.enqueue({ type: 'guardPosition', player: ME, objects: [a.id], at: { x: 700, y: 700 } });
    g.world.enqueue({ type: 'guardZone', player: ME, objects: [b.id], at: { x: 700, y: 700 }, radius: 100 });
    g.world.enqueue({ type: 'guardObject', player: ME, objects: [c.id], target: friend.id });
    g.run(900);
    expect(standing(g, w)).toBe(300);
  });
});

describe('Fray scrap: a wreck shot down is gone with its scrap, and nobody is paid', () => {
  it('the shooter\'s scrap and money are unchanged; a Tinker sent for the scrap afterwards gets none, while one sent to an untouched wreck does', () => {
    const g = world();
    const pool = (): number => (g.world.players[ME] as { scrap?: number }).scrap ?? 0;
    const shot = wreckBy(g, FOE, ME, 700, 700);
    const kept = wreckBy(g, FOE, ME, 1000, 700);
    expect(wreckOf(shot)?.scrap).toBeGreaterThan(0);
    const scrapBefore = pool();
    const moneyBefore = g.world.players[ME]?.money;
    const gun = g.make('u2050.Rattler', ME, 660, 700);
    g.world.enqueue({ type: 'attackObject', player: ME, objects: [gun.id], target: shot.id });
    g.run(600);
    expect(g.world.get(shot.id)).toBeUndefined();
    expect(pool()).toBe(scrapBefore);
    expect(g.world.players[ME]?.money).toBe(moneyBefore);
    const tinker = g.make('u2050.Tinker', ME, 700, 760);
    g.world.enqueue({ type: 'gatherScrap', player: ME, objects: [tinker.id], target: shot.id });
    g.run(600);
    expect(pool()).toBe(scrapBefore);
    g.world.enqueue({ type: 'gatherScrap', player: ME, objects: [tinker.id], target: kept.id });
    g.run(900);
    expect(pool()).toBeGreaterThan(scrapBefore);
  });
});
