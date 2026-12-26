// The tuning catalogue (M7 WP-B, plan 9.2): every row is a field the sim may change in a running game, and one template's rows resolve to
// canonical paths through its sets. Mutation B9 (the catalogue offers a restart-only field) fails the first test.
import { describe, expect, it } from 'vitest';
import { parsePath, formatPath } from '@threat-command/packs';
import { classifyLiveField, classifyLivePath, LIVE_FIELDS } from '@threat-command/sim';
import { COMMON_DAMAGE_TYPES, TUNABLE_FIELDS, defUsesOf, fieldSlotsOf, humanize, localUsersIndex, readPath, shortId, titleFromVia, viaOf } from '../../src/tuning/catalog';
import { CRUSADER, GUN, HUMVEE, SCORPION, fixtureDocs } from './fixtureDocs';

describe('tuning.catalog', () => {
  it('every row is live or newObjects in the sim registry', () => {
    expect(TUNABLE_FIELDS.length).toBeGreaterThanOrEqual(30);
    expect(LIVE_FIELDS.length).toBeGreaterThan(0);
    for (const r of TUNABLE_FIELDS) {
      // body rows are checked with a body type, as the host classifies them; every other row needs no component type
      const cls = classifyLiveField(r.kind, r.pathPattern, r.group === 'body' ? 'body.active' : undefined);
      expect(cls, `${r.id} (${r.kind} ${r.pathPattern})`).not.toBe('restart');
      expect(cls, `${r.id} liveHint`).toBe(r.liveHint);
    }
    // the armour row expands over damage types: each concrete path is live too
    for (const t of COMMON_DAMAGE_TYPES) expect(classifyLivePath('armors', `damagePercent.${t}`)).toBe('live');
  });

  it('every concrete field of a fixture template classifies as its row says (canonical paths, body type passed)', () => {
    const slots = fieldSlotsOf(CRUSADER, fixtureDocs());
    expect(slots.length).toBeGreaterThan(20);
    for (const s of slots) expect(classifyLivePath(s.kind, s.path, s.componentType ?? undefined), `${s.kind} ${s.path}`).toBe(s.row.liveHint);
    for (const s of slots) { const p = parsePath(s.path); expect(Array.isArray(p) ? formatPath(p) : p).toBe(s.path); }
  });

  it('a Crusader lists cost, build time, max health, the gun, armour percentages, movement and vision (AC4.1 fields)', () => {
    const slots = fieldSlotsOf(CRUSADER, fixtureDocs());
    const at = slots.filter((s) => s.row.group !== 'refs').map((s) => `${s.kind} ${s.entry} ${s.path}`);
    expect(at).toEqual(expect.arrayContaining([
      `objects ${CRUSADER} cost.money`,
      `objects ${CRUSADER} cost.buildTimeSec`,
      `objects ${CRUSADER} components[key=ModuleTag_02].config.maxHealth`,
      `objects ${CRUSADER} components[key=ModuleTag_02].config.initialHealth`,
      `weapons ${GUN} damage.primary`,
      `weapons ${GUN} range`,
      `weapons ${GUN} delayBetweenShotsMs.min`,
      `weapons ${GUN} delayBetweenShotsMs.max`,
      `weapons ${GUN} clipSize`,
      `weapons ${GUN} clipReloadMs`,
      'armors zh.TankArmor damagePercent.armorPiercing',
      'armors zh.TankArmor damagePercent.smallArms',
      'locomotors zh.CrusaderLocomotor speed',
      'locomotors zh.CrusaderLocomotor acceleration',
      'locomotors zh.CrusaderLocomotor turnRateDegPerSec',
      `objects ${CRUSADER} vision.range`,
      `objects ${CRUSADER} vision.shroudClearRange`,
    ]));
    // the physics component's config is not a body: no row
    expect(at.some((p) => p.includes('ModuleTag_04'))).toBe(false);
    // the reference rows the model clones through
    expect(slots.filter((s) => s.row.group === 'refs').map((s) => s.path)).toEqual(['weaponSets[key=].weapons[slot=primary].ref', 'armorSets[key=].armor', 'locomotorSets[set=normal].refs']);
  });

  it('groups each distinct weapon with every set and slot that names it (Humvee: two sets, three weapons)', () => {
    const humvee = fixtureDocs().objects?.entries.find((e) => (e as { id: string }).id === HUMVEE) as Record<string, unknown>;
    const defs = defUsesOf(humvee).filter((d) => d.kind === 'weapons');
    expect(defs.map((d) => [d.id, d.title, d.sites.map((s) => s.path)])).toEqual([
      ['zh.HumveeGun', 'Primary weapon (default set, playerUpgrade set)', ['weaponSets[key=].weapons[slot=primary].ref', 'weaponSets[key=playerUpgrade].weapons[slot=primary].ref']],
      ['zh.HumveeMissileWeaponAirDummy', 'Secondary weapon', ['weaponSets[key=].weapons[slot=secondary].ref']],
      ['zh.HumveeMissileWeapon', 'Secondary weapon (playerUpgrade set)', ['weaponSets[key=playerUpgrade].weapons[slot=secondary].ref']],
    ]);
    // movement: every locomotor of every set (solar.io: "support all locomotions"), normal first, each site carrying its set's whole list
    const loco = defUsesOf(humvee).filter((d) => d.kind === 'locomotors');
    expect(loco.map((d) => [d.id, d.title, d.sites[0]?.path, d.sites[0]?.value])).toEqual([
      ['zh.HumveeLocomotor', 'Movement', 'locomotorSets[set=normal].refs', ['zh.HumveeLocomotor', 'zh.HumveeWheelsLocomotor']],
      ['zh.HumveeWheelsLocomotor', 'Movement', 'locomotorSets[set=normal].refs', ['zh.HumveeLocomotor', 'zh.HumveeWheelsLocomotor']],
      ['zh.HumveeLocomotor', 'Movement (panic set)', 'locomotorSets[set=panic].refs', ['zh.HumveeLocomotor']],
    ]);
    expect([titleFromVia('locomotors', 'locomotorSets[set=panic] -> zh.HumveeLocomotor'), titleFromVia('locomotors', 'locomotorSets[set=normal] -> zh.HumveeLocomotor')]).toEqual(['Movement (panic set)', 'Movement']);
  });

  it('the via line and its title round-trip (the panel only gets the via text)', () => {
    const humvee = fieldSlotsOf(HUMVEE, fixtureDocs());
    const gun = humvee.find((s) => s.entry === 'zh.HumveeGun' && s.path === 'damage.primary');
    expect(gun && viaOf(gun)).toBe('weaponSets[key=].weapons[slot=primary], weaponSets[key=playerUpgrade].weapons[slot=primary] -> zh.HumveeGun');
    expect(titleFromVia('weapons', gun ? viaOf(gun) : null)).toBe('Primary weapon (default set, playerUpgrade set)');
    expect(titleFromVia('armors', 'armorSets[key=] -> zh.TankArmor')).toBe('Armour');
    expect(titleFromVia('locomotors', 'locomotorSets[set=normal] -> zh.X')).toBe('Movement');
  });

  it('a field the entry does not have is left out, never shown as a dash', () => {
    const docs = fixtureDocs();
    const crusader = docs.objects?.entries.find((e) => (e as { id: string }).id === CRUSADER) as { vision?: unknown };
    delete crusader.vision;
    expect(fieldSlotsOf(CRUSADER, docs).some((s) => s.path.startsWith('vision.'))).toBe(false);
    expect(fieldSlotsOf('zh.NoSuchThing', docs)).toEqual([]);
  });

  it('readPath follows key selectors and never guesses', () => {
    const crusader = fixtureDocs().objects?.entries[0];
    expect(readPath(crusader, 'weaponSets[key=].weapons[slot=primary].ref')).toBe(GUN);
    expect(readPath(crusader, 'components[key=ModuleTag_02].config.maxHealth')).toBe(480);
    expect(readPath(crusader, 'weaponSets[key=upgraded].weapons[slot=primary].ref')).toBeUndefined();
    expect(readPath(crusader, 'cost.nope')).toBeUndefined();
  });

  it('localUsersIndex counts set slots: the gun has two users, the tank armour two, the Crusader locomotor one', () => {
    const u = localUsersIndex(fixtureDocs());
    expect(u.weapons.get(GUN)).toEqual([CRUSADER, SCORPION]);
    expect(u.armors.get('zh.TankArmor')).toEqual([CRUSADER, SCORPION]);
    expect(u.locomotors.get('zh.CrusaderLocomotor')).toEqual([CRUSADER]);
  });

  it('row ids are unique and every group the panel draws has rows', () => {
    const ids = TUNABLE_FIELDS.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of ['cost', 'body', 'weapon', 'armor', 'movement', 'vision', 'refs']) expect(TUNABLE_FIELDS.some((r) => r.group === g), g).toBe(true);
  });

  it('names read as words: humanize and shortId', () => {
    expect(humanize('armorPiercing')).toBe('Armor piercing');
    expect(humanize('subdualUnresistable')).toBe('Subdual unresistable');
    expect(shortId('zh.AmericaTankCrusader')).toBe('AmericaTankCrusader');
    expect(shortId('ov.CrusaderTankGun_MOD_AmericaTankCrusader')).toBe('CrusaderTankGun_MOD_AmericaTankCrusader');
  });
});
