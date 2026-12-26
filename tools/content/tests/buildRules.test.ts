// WP-4A: the faction documents and the archetype library produce a valid gen.rules/6 ruleset the sim compiles, with what the documents state taken from them and the rest from the archetypes.
import { describe, expect, it } from 'vitest';
import { validateRulesFileV6 } from '@threat-command/packs';
import { compileContent, rulesetFromFiles } from '@threat-command/sim';
import { buildRules } from '../build-rules';
import { clone, entriesOf, objectOf, toolchain } from './helpers';

describe('the u2050 ruleset', () => {
  const { built, lib, models } = toolchain();

  it('is thirteen valid gen.rules/6 files, and the sim compiles all 201 objects (117 entries, 8 helper objects, the map\'s supply dock and its 65 props)', () => {
    expect(Object.keys(built.files).sort()).toEqual(['armors', 'commandSets', 'commands', 'factions', 'gameData', 'locomotors', 'objectCreationLists', 'objects', 'sciences', 'skirmishAi', 'specialPowers', 'upgrades', 'weapons']);
    for (const [kind, doc] of Object.entries(built.files)) expect(validateRulesFileV6(doc).errors, kind).toEqual([]);
    const content = compileContent(rulesetFromFiles(built.files as never));
    expect(content.templates.length).toBe(258); /* K9: the Stoker (+1), 248 before; */ /* K8: the Crucible (+1), 247 before; */ /* K11: FirebreakSegment (+1), 246 before; */ /* Kiln Pyre Slag: Field_Slag, the helper the Pyre's shell makes, 244 before; */ /* O4: the four capturable map structures (tools/content/objectives.json), 235 before; O5: the sixteen garrisonable variants of the civic props (tools/content/garrisons.json), 219 before; L4: the Strike Corridor's aircraft; U2: the Canopy; U3: the Rookery; U1: the Talon and the Stratos */ // the twenty-four landmarks of maps 02 to 10, the four fixtures, the eight civic props, the four landmark props; FI-7 R1: the Scrap Rain pile; // the objects the Zero Hour strip left, the Trojan pulse field (FI-6c-1) and the Caravan (FI-6c-13a); FI-7 F0 removed the 34 power helper objects // merge with the Fray tree (251 on the Kiln track alone)
    expect(models.flatMap((m) => m.entries).length).toBe(129); // merge: the Writ (+1 on main) // K10: the Cinder; K9: the Stoker; K8: the Crucible; U2: the Canopy // merge with the Fray tree (123 on the Kiln track alone)
  });

  it('the kind largeFrame is on the Mandate, the Writ and the Decree and on nothing else (the Null Directive large size class; small is infantry)', () => {
    const objects = entriesOf(built, 'objects') as Record<string, any>[];
    expect(objects.filter((o) => o.kinds.includes('largeFrame')).map((o) => o.id).sort()).toEqual(['u2050.Decree', 'u2050.Mandate', 'u2050.Writ']);
    for (const id of ['u2050.Mandate', 'u2050.Writ']) expect(objects.find((o) => o.id === id)!.kinds, id).toContain('machine');
    expect(objects.find((o) => o.id === 'u2050.Stalker')!.kinds).not.toContain('largeFrame');
  });

  it('every reference between its entries resolves: weapons, armours, locomotors, command sets, commands, prerequisites, factions, hooks', () => {
    const ids = (kind: string): Set<string> => new Set(entriesOf(built, kind).map((e) => String(e['id'])));
    const objects = ids('objects'); const weapons = ids('weapons'); const armors = ids('armors'); const locos = ids('locomotors'); const sets = ids('commandSets');
    const commands = ids('commands'); const upgrades = ids('upgrades');
    for (const o of entriesOf(built, 'objects') as Record<string, any>[]) {
      for (const s of o.armorSets) expect(armors.has(s.armor), `${o.id} armour ${s.armor}`).toBe(true);
      for (const s of o.weaponSets) for (const w of s.weapons) expect(weapons.has(w.ref), `${o.id} weapon ${w.ref}`).toBe(true);
      for (const s of o.locomotorSets) for (const r of s.refs) expect(locos.has(r), `${o.id} locomotor ${r}`).toBe(true);
      if (o.commandSet !== null) expect(sets.has(o.commandSet), `${o.id} command set ${o.commandSet}`).toBe(true);
      for (const p of o.prerequisites) for (const t of (p.anyOfObjects ?? [])) expect(objects.has(t), `${o.id} prerequisite ${t}`).toBe(true);
      for (const c of o.components) for (const t of (c.config.spawnTemplates ?? []) as string[]) expect(objects.has(t), `${o.id} spawns ${t}`).toBe(true);
    }
    for (const s of entriesOf(built, 'commandSets') as Record<string, any>[]) for (const sl of s.slots) expect(commands.has(sl.command), `${s.id} button ${sl.command}`).toBe(true);
    for (const c of entriesOf(built, 'commands') as Record<string, any>[]) {
      if (c.object !== null) expect(objects.has(c.object), `${c.id} object ${c.object}`).toBe(true);
      if (c.upgrade !== null) expect(upgrades.has(c.upgrade), `${c.id} upgrade ${c.upgrade}`).toBe(true);
    }
    for (const f of entriesOf(built, 'factions') as Record<string, any>[]) {
      expect(objects.has(f.startingBuilding), f.id).toBe(true);
      for (const u of f.startingUnits) expect(objects.has(u), `${f.id} starts with ${u}`).toBe(true);
    }
    const hooks = (entriesOf(built, 'gameData')[0] as any).hooks as Record<string, string | null>;
    for (const [k, v] of Object.entries(hooks)) if (v !== null) expect(upgrades.has(v), `hook ${k}`).toBe(true);
  });

  it('takes every cost from the documents', () => {
    let checked = 0;
    for (const m of models) {
      for (const e of m.entries) {
        if (e.cost === null) continue;
        expect(objectOf(built, e.id).cost.money, `${e.id} costs what ${m.slug}.json says`).toBe(e.cost);
        checked++;
      }
    }
    expect(checked).toBe(124); // K10: the Cinder states its cost (1500). Earlier:  K9: the Stoker states its cost (700); K8: the Crucible states its cost (1400) // U2: the Canopy states its cost (1100) // FI-7 R2: the Ghost decoy states its cost (0) // every entry that states a cost (the support objects state none) // U3: the Rookery; U1: the Talon and the Stratos; FI-7 R2: the Ghost decoy states its cost (0) // every entry that states a cost (the support objects state none) // merge with the Fray tree (117 on the Kiln track alone)
    expect(objectOf(built, 'u2050.Sabre').cost.money).toBe(1050);
    expect(objectOf(built, 'u2050.OrbitalLance').cost.money).toBe(4400);
  });

  it('takes everything else from the archetype: change the archetype and the object follows, change the document and the cost follows', () => {
    const lib2 = clone(lib);
    lib2.objects['vehicle.mbt']!.hp = 999;
    lib2.weapons['coilgun']!.damage = 77;
    // the shipped tuning.json gives the tanks their own health; without its rows they follow the archetype
    const untuned = models.map((m) => ({ ...m, entries: m.entries.map(({ tuning: _tuning, ...e }) => e) }));
    const b = buildRules({ lib: lib2, models: untuned });
    expect(objectOf(b, 'u2050.Sabre').components[0].config.maxHealth).toBe(999);
    expect(objectOf(b, 'u2050.Ram').components[0].config.maxHealth).toBe(999);
    expect(objectOf(buildRules({ lib: lib2, models }), 'u2050.Sabre').components[0].config.maxHealth).toBe(240);
    expect((entriesOf(b, 'weapons').find((w) => w['id'] === 'u2050.Weapon_Coilgun') as any).damage.primary).toBe(77);
    const models2 = models.map((m) => ({ ...m, entries: m.entries.map((e) => ({ ...e })) }));
    models2[0]!.entries.find((e) => e.slug === 'sabre')!.cost = 1234;
    expect(objectOf(buildRules({ lib, models: models2 }), "u2050.Sabre").cost.money).toBe(1234);
  });

  it('reads the abilities it can: the Drill Yard trains Levy two at a time, the heroes are limited to one, and Heat replaced the Levy horde', () => {
    const levy = objectOf(built, 'u2050.Levy');
    expect(levy.components.some((c: any) => c.type === 'horde')).toBe(false);
    const yard = objectOf(built, 'u2050.DrillYard');
    expect(yard.components.find((c: any) => c.type === 'production').config.quantityModifiers).toEqual([{ object: 'u2050.Levy', quantity: 2 }]);
    for (const hero of ['u2050.Wraith', 'u2050.Vesper', 'u2050.Nomad']) expect(objectOf(built, hero).maxSimultaneousOfType, hero).toBe(1);
    expect(objectOf(built, 'u2050.Warden').maxSimultaneousOfType ?? 0).toBe(0);
    expect(objectOf(built, 'u2050.Warden').components.some((c: any) => c.type === 'horde')).toBe(false);
  });

  it('lists what it could not read instead of guessing: abilities, upgrade effects, powers, promotions', () => {
    const n = built.report.notEncoded;
    expect(n.abilities.some((a) => a.id === 'u2050.Conductor' && a.ability.startsWith('Swarm Expansion'))).toBe(false); // C2: built (covered by the Swarm Expansion upgrade row)
    expect(n.abilities.some((a) => a.id === 'u2050.Warden' && a.ability.startsWith('Breach Kit'))).toBe(false); // mapped since Phase E
    expect(n.abilities.some((a) => a.id === 'u2050.Warden' && a.ability.startsWith('Stun Grenades'))).toBe(false); // mapped, so not listed
    expect(n.abilities.some((a) => a.ability.startsWith('Trained'))).toBe(false); // read, so not listed
    expect(n.powers).toEqual([]); // FI-7 G: no placeholder card is left, every card's power is built
    expect(n.upgrades.map((u) => u.id)).toEqual([]); // nothing is left unread: the Host's Stoker (K9) and Firestorm's Cinder (K10) are built
    expect(Object.keys(n.promotions)).toEqual([]); // FI-7 G: no card level still holds a deferred card
    expect(n.upgrades.some((u) => u.id === 'u2050.Upgrade_KiteGun')).toBe(false); // encoded by Phase F
    for (const id of ['u2050.Upgrade_SensorDrone', 'u2050.Upgrade_MakeReal', 'u2050.Upgrade_DecoyMode', 'u2050.Upgrade_SeizureTeams']) expect(n.upgrades.some((u) => u.id === id), id).toBe(false); // an ability line gives them their effect
  });

  it('gives the builder a button for every structure its faction can build, and each producer buttons for the units the document says it builds', () => {
    const set = (id: string): Record<string, any> => (entriesOf(built, 'commandSets') as Record<string, any>[]).find((s) => s.id === id)!;
    const cmd = (id: string): Record<string, any> => (entriesOf(built, 'commands') as Record<string, any>[]).find((c) => c.id === id)!;
    const built2 = (id: string): string[] => set(id).slots.map((s: any) => cmd(s.command)).filter((c: any) => c.action === 'dozerConstruct').map((c: any) => c.object);
    expect(built2('u2050.Set_Mason')).toContain('u2050.Foundry');
    // the headquarters is the last construct button, so a lost one can be raised again (report threat_command-21)
    expect(built2('u2050.Set_Mason').at(-1)).toBe('u2050.CommandHub');
    expect(built2('u2050.Set_Mason').length).toBe(13);
    expect(built2('u2050.Set_Rigger').length).toBe(11);
    expect(built2('u2050.Set_Tinker').length).toBe(9); // Fray cuts: the Barricade button is gone (10 before)
    expect(objectOf(built, 'u2050.Mason').commandSet).toBe('u2050.Set_Mason');
    const trains = (id: string): string[] => set(id).slots.map((s: any) => cmd(s.command)).filter((c: any) => c.action === 'unitBuild').map((c: any) => c.object);
    expect(trains('u2050.Set_Foundry')).toEqual(['u2050.Sabre', 'u2050.Longbow', 'u2050.Dart', 'u2050.Mender', 'u2050.Vigil', 'u2050.Kite', 'u2050.Lumen', 'u2050.Hush']); // the Forward Relay is the Netrunner general's: on Set_Foundry_Netrunner only
    expect(trains('u2050.Set_CommandHub')).toEqual(['u2050.Mason']);
    expect(trains('u2050.Set_Cache')).toEqual(['u2050.Tinker']);
    // every structure's set can sell it (a unit's set cannot; the decoys' own sets sell too); the garrisonable neutral buildings (O5) are not the player's to sell: their set holds Evacuate alone; nor are the capturable map structures (O4, kind `objective`), which only change hands
    const structureSets = new Set((entriesOf(built, 'objects') as Record<string, any>[]).filter((o) => o.kinds.includes('structure') && !o.kinds.includes('portableStructure') && o.commandSet !== undefined && o.commandSet !== null && o.commandSet !== 'u2050.Set_Garrison' && !o.kinds.includes('objective')).map((o) => o.commandSet as string));
    expect(structureSets.size).toBeGreaterThan(30);
    // the Sell button sits last: slot 14 of a 14-slot set, slot 16 of a 16-slot one (a structure with more than 12 buttons)
    for (const s of (entriesOf(built, "commandSets") as Record<string, any>[]).filter((x) => structureSets.has(x.id))) expect(s.slots.some((x: any) => x.command === 'u2050.Cmd_Sell' && (x.slot === 14 || x.slot === 16)), `${s.id} can sell`).toBe(true);
    // the transports' riders get out with Evacuate (2050 visual review rank 19)
    const transport = (entriesOf(built, "commandSets") as Record<string, any>[]).find((x) => x.id === 'u2050.Set_Transport')!;
    expect(transport.slots.map((x: any) => (entriesOf(built, "commands") as Record<string, any>[]).find((c) => c.id === x.command)!.action)).toEqual(['evacuate']);
  });

  it('makes the tech tree from the archetypes\' needs: the Foundry waits for the Muster Point, a tier-2 tank for the Ops Center, a faction with no power grid for nothing', () => {
    expect(objectOf(built, 'u2050.Foundry').prerequisites).toEqual([{ anyOfObjects: ['u2050.MusterPoint'] }]); // FI-7 F0: it waited for the Depot before
    expect(objectOf(built, 'u2050.Vesper').prerequisites).toEqual([{ anyOfObjects: ['u2050.AssemblyPlant'] }]); // FI-7 F0
    expect(objectOf(built, 'u2050.Vigil').prerequisites).toEqual([{ anyOfObjects: ['u2050.OpsCenter'] }, { withoutUpgrade: 'u2050.Upgrade_GeneralSkyward' }, { withoutUpgrade: 'u2050.Upgrade_GeneralNetrunner' }]); // the Vigil's rank gate went with the strip; the Ops Center stays; two generals remove it
    expect(objectOf(built, 'u2050.Sabre').prerequisites).toEqual([]);
    expect(objectOf(built, 'u2050.Interceptor').prerequisites).toEqual([{ anyOfObjects: ['u2050.MusterPoint'] }]);
    expect(objectOf(built, 'u2050.FusionPlant').prerequisites).toEqual([]);
    // Fray has no power role: nothing waits for a power plant, and nothing draws power
    expect(objectOf(built, 'u2050.Camp').prerequisites).toEqual([]);
    for (const e of models.find((m) => m.slug === 'fray')!.entries) expect(objectOf(built, e.id).energy, e.id).toEqual({ production: 0, bonus: 0 });
    expect(objectOf(built, 'u2050.FusionPlant').energy.production).toBeGreaterThan(0);
    expect(objectOf(built, 'u2050.Foundry').energy.production).toBeLessThan(0);
  });

  it('counts the right structures for victory and lets a builder raise a lost HQ again', () => {
    for (const hq of ['u2050.CommandHub', 'u2050.CommandBunker', 'u2050.Hideout']) {
      expect(objectOf(built, hq).kinds).toEqual(expect.arrayContaining(['commandCenter', 'mpCountForVictory']));
      expect(objectOf(built, hq).buildable).toBe('yes');
    }
    expect(objectOf(built, 'u2050.Interceptor').kinds).not.toContain('mpCountForVictory');
    expect(objectOf(built, 'u2050.ArgentWall').buildable).toBe('yes');
  });

  it('does not count the Null Directive Reactor for victory (FI-8 C4a); its Core, Fabricator and Intake and other factions\' power plants still do', () => {
    expect(objectOf(built, 'u2050.Reactor').kinds).toEqual(expect.arrayContaining(['structure', 'fsPower']));
    expect(objectOf(built, 'u2050.Reactor').kinds).not.toContain('mpCountForVictory');
    for (const id of ['u2050.Core', 'u2050.Fabricator', 'u2050.Intake', 'u2050.FusionPlant']) expect(objectOf(built, id).kinds, id).toContain('mpCountForVictory');
  });

  it('sets the game data hooks from the documents: the veteran, elite and heroic upgrades; Unity and Runner Boots went with the strip, so those hooks are off', () => {
    const hooks = (entriesOf(built, 'gameData')[0] as any).hooks;
    expect(hooks).toEqual({
      veteranUpgrade: 'u2050.Upgrade_Veteran', eliteUpgrade: 'u2050.Upgrade_Elite', heroicUpgrade: 'u2050.Upgrade_Heroic', nationalismUpgrade: null,
      fanaticismUpgrade: null, workerSupplyBoostUpgrade: null, bridgeTemplate: null,
    });
  });

  it('offers Argent, Kiln, Fray and Null Directive to a skirmish (they have plans) and no sub-faction', () => {
    const factions = entriesOf(built, 'factions') as Record<string, any>[];
    expect(factions.filter((f) => f.playable).map((f) => f.id)).toEqual(['u2050.FactionArgent', 'u2050.FactionFray', 'u2050.FactionKiln', 'u2050.FactionNullDirective']);
    expect(factions.length).toBe(4);
    expect(built.roster.objects).toContain('u2050.Sabre');
    expect(built.roster.objects).not.toContain('u2050.Nova');
    expect(built.roster.objects).not.toContain('u2050.RepairDrone');
  });

  it('Null Directive starts with its Core and an Assembler, on its own side, with no Zero Hour counterpart footprint (docs/plans/2050-originality.md)', () => {
    const f = (entriesOf(built, 'factions') as Record<string, any>[]).find((x) => x.id === 'u2050.FactionNullDirective')!;
    expect(f).toMatchObject({ label: 'Null Directive', side: 'u2050.null-directive', baseSide: 'null-directive', playable: true, startingBuilding: 'u2050.Core', startingUnits: ['u2050.Assembler'] });
    // the Core is the headquarters, the Assembler builds the Reactor, Fabricator, Intake and Sentinel
    expect(objectOf(built, 'u2050.Core').cost.money).toBe(1800);
    expect(objectOf(built, 'u2050.Assembler').cost.money).toBe(700);
    expect(built.roster.objects).toEqual(expect.arrayContaining(['u2050.Core', 'u2050.Assembler', 'u2050.Reactor', 'u2050.Fabricator', 'u2050.Intake', 'u2050.Sentinel', 'u2050.Tote', 'u2050.Mite', 'u2050.Stalker', 'u2050.Ripper', 'u2050.Packet']));
    expect(built.roster.objects).toContain('u2050.Herald'); // the Aggressive mode's walking reactor is trained at the Fabricator (assignments.json production), gated by its upgrade prerequisite
  });

  it('the draft report says, for every object, which numbers came from the archetype', () => {
    const rows = built.report.entries.filter((e) => e.kind !== 'upgrade' && e.kind !== 'map' && e.kind !== 'helper' && e.kind !== 'decoy');
    expect(rows.length).toBe(129); // K10: the Cinder. Earlier:  K9: the Stoker; K8: the Crucible // U2: the Canopy // FI-7 R2: the Ghost decoy // U3: the Rookery; U1: the Talon and the Stratos; FI-7 R2: the Ghost decoy // merge with the Fray tree (123 on the Kiln track alone)
    expect(built.report.entries.filter((e) => e.kind === 'decoy').map((e) => e.id)).toEqual([]); // the Fray decoy buildings went with the strip
    for (const r of rows) {
      // a number is the archetype's or tuning.json's, never both and never neither
      expect(((r.fromArchetype['hp'] as number | undefined) ?? (r.fromTuning?.['hp'] as number | undefined)) ?? 0, r.id).toBeGreaterThan(0);
      expect(((r.fromArchetype['buildTimeSec'] as number | undefined) ?? (r.fromTuning?.['buildTimeSec'] as number | undefined)) ?? -1, r.id).toBeGreaterThanOrEqual(0);
    }
    const sabre = rows.find((r) => r.id === 'u2050.Sabre')!;
    expect(sabre.fromDocs).toEqual(expect.arrayContaining(['cost', 'at']));
    expect(sabre.fromArchetype['cost']).toBeUndefined(); // the document's cost is not an archetype default
    expect(sabre.fromArchetype['weapon.primary']).toMatchObject({ archetype: 'coilgun' });
    const noDocCost = rows.find((r) => !r.fromDocs.includes('cost') && r.fromDocs.length > 0)!;
    expect(noDocCost.fromArchetype['cost'], noDocCost.id).toBeDefined(); // no document cost: the archetype's
  });
});
