// Strings (WP-4A) and unit bindings (WP-4E).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateUiStrings } from '@threat-command/packs';
import { artClassOf, bindUnits, bulkFactor, checkBindings, extentsOfRelease, readArtIndex, readArtScale, scaleOf } from '../bind-units';
import { loadMeshoptDecoder } from '../lib/glbBounds';
import type { ArtIndex, BindObject } from '../bind-units';
import { buildStrings } from '../build-strings';
import { clone, entriesOf, REPO, toolchain } from './helpers';

describe('ui/strings/en.json', () => {
  const { models, built } = toolchain();
  const file = buildStrings(models, built.labels); // the decoys' construct buttons are labelled by the ability that makes them
  const value = (k: string): string | undefined => file.strings.find((s) => s.key === k)?.value;

  it('is a valid gen.strings/0 file: lowercase, sorted, unique keys', () => {
    expect(validateUiStrings(file).errors).toEqual([]);
    const keys = file.strings.map((s) => s.key);
    expect(keys).toEqual([...keys].sort());
    expect(new Set(keys).size).toBe(keys.length);
    expect(file.strings.length).toBeGreaterThan(800);
  });

  it('names and describes every object of the faction documents, in the document\'s words', () => {
    for (const m of models) for (const e of m.entries) {
      expect(value(`${e.id}.name`.toLowerCase()), e.id).toBe(e.name);
      if (e.concept !== '') expect(value(`${e.id}.desc`.toLowerCase()), e.id).toBe(e.concept.trim());
    }
    expect(value('u2050.sabre.name')).toBe('Sabre');
    expect(value('u2050.sabre.desc')).toBe('Fast, well-armoured tank with a coilgun. The default answer to enemy armour.');
    expect(value('u2050.sabre.weak')).toBe('Massed anti-vehicle infantry, aircraft');
  });

  it('has no string for the mine upgrades and the Orbital Taps (FI-6b-1: the Kiln sells none of them)', () => {
    expect(file.strings.filter((s) => /shrapnelmines|empmines|orbitaltap/i.test(s.key)).map((s) => s.key)).toEqual([]);
  });

  it('names each object-upgrade button after its own upgrade, not after the ability line it sits under (Plasma Injectors survives the strip; the Trojan payloads went with FI-6c-1; the Bison thermite kit and the escort drones are cut)', () => {
    expect(value('u2050.cmd_upgradeplasmainjectors.label')).toBe('Plasma Injectors');
    expect(file.strings.filter((s) => s.key.endsWith('.label') && s.key.startsWith('u2050.cmd_upgrade') && /upgrades$/.test(s.value)).map((s) => s.key)).toEqual([]);
  });

  it('says what every promotion card does: its power\'s words, or for a card that buys no power (Stalker Firmware) what its science does (FI-7 P)', () => {
    expect(value('u2050.cmd_promotecard_standard_r2_relaydrop.tip')).toBe('Call down a Relay Pylon and two Kites; the pylon is a Mesh node for 90 seconds. Cooldown 2 minutes.'); // an Argent card: the card's own line in generals.json
    expect(value('u2050.cmd_promotecard_standard_r2_widemesh.label')).toBe('Wide Mesh');
    expect(value('u2050.cmd_promotecard_standard_r2_widemesh.tip')).toBe('The Mesh reaches 25% further than before.');
    expect(value('u2050.cmd_promotecard_standard_r2_stalkerfirmware.tip')).toBe('Stalkers and Rippers you build start Veteran: 15% more health, 10% faster fire.'); // N9: a trait card's own line
    expect(value('u2050.cmd_promotecard_swarm_r2_swarmstalkerfirmware.label')).toBe('Stalker Firmware'); // the four keys all print the one name (card `label`)
    expect(value('u2050.cmd_promotecard_colossus_r3_colossusstalkerfirmware.label')).toBe('Stalker Firmware');
    expect(value('u2050.cmd_promotecard_grid_r3_gridstalkerfirmware.label')).toBe('Stalker Firmware');
    expect(value('u2050.cmd_promotecard_standard_r2_stalkerfirmware.label')).toBe('Stalker Firmware');
    for (const c of entriesOf(built, 'commands') as Record<string, any>[]) {
      if (c.action === 'purchaseScience' && /^u2050\.Cmd_Promote/.test(c.id)) expect(value(`${c.id}.tip`.toLowerCase()), c.id).toBeDefined();
    }
  });

  it('the Drone Cloud power is read as "Nanite Cloud" on its name, its buttons and its tooltip, while its ids stay u2050.Power_DroneCloud (a retitle changes words only)', () => {
    expect(value('u2050.power_dronecloud.name')).toBe('Nanite Cloud');
    expect(value('u2050.cmd_powerdronecloud.label')).toBe('Nanite Cloud');
    expect(value('u2050.cmd_shortcutdronecloud.label')).toBe('Nanite Cloud');
    expect(value('u2050.cmd_powerdronecloud.tip')).toContain('For 20 seconds it eats every enemy soldier, machine and building');
    expect(file.strings.some((x) => /drone cloud/i.test(x.value))).toBe(false);
    expect(entriesOf(built, 'specialPowers').map((p: Record<string, any>) => p['id'])).toContain('u2050.Power_DroneCloud');
    expect(readFileSync(join(REPO, 'content/help/u2050/factions/argent.md'), 'utf8')).toContain('- **Nanite Cloud** (from Orbital Lance): A slow nanite cloud');
  });

  it('gives each button the label of what it builds, trains or researches', () => {
    expect(value('u2050.cmd_trainsabre.label')).toBe('Sabre');
    expect(value('u2050.cmd_buildfoundry.label')).toBe('Foundry');
    expect(value('u2050.cmd_upgradelogisticsai.label')).toBe('Logistics AI');
    for (const c of entriesOf(built, 'commands') as Record<string, any>[]) {
      if (c.action === 'unitBuild' || c.action === 'dozerConstruct' || c.action === 'playerUpgrade') expect(value(`${c.id}.label`.toLowerCase()), c.id).toBeDefined();
    }
  });
});

/** Objects that draw as the engine's stand-in until the content release has their model (`model: true` on the template object in `archetypes/abilities.json`). */
/** Objects the engine draws with its own stand-ins: the four ability helpers and the map's props (tools/content/props.json, drawn by the prop layer). */
const PROP_IDS = Object.keys((JSON.parse(readFileSync(join(REPO, 'tools/content/props.json'), 'utf8')) as { entries: Record<string, unknown> }).entries).map((n) => `u2050.prop.${n}`).sort();
/** O5: the garrisonable variants of the civic props (tools/content/garrisons.json) have no model of their own: the picture draws them with their prop's. */
const GARRISON_IDS = (JSON.parse(readFileSync(join(REPO, 'tools/content/garrisons.json'), 'utf8')) as { props: string[] }).props.map((n) => `u2050.garrison.${n}`).sort();
const STAND_INS = ['u2050.DropPadCrate', 'u2050.PartisanTrap', 'u2050.ScrapRainPile', 'u2050.Wreck', ...GARRISON_IDS, ...PROP_IDS];

describe('unit bindings', () => {
  const { built } = toolchain();
  const art = readArtIndex(join(REPO, 'tools/content/art-index.json'));
  const cfg = readArtScale(join(REPO, 'tools/content/art-scale.json'));
  const bindObjects = (entriesOf(built, 'objects') as { id: string; kinds: string[]; geometry: BindObject['footprint'] }[]).map((o): BindObject => ({ id: o.id, cls: artClassOf(o.kinds), footprint: o.geometry, ...(built.helperObjects.includes(o.id) ? { noModel: true } : {}), ...(built.decoyArt[o.id] !== undefined ? { artOf: built.decoyArt[o.id]! } : {}) }));
  const objects = bindObjects.map((o) => o.id);

  const NULL_DIRECTIVE_NO_ART: string[] = []; // every Null Directive piece has a model (the Audit and the Veto since 2026-12-12, card A7)

  // The art of the objects the Zero Hour strip removed (FI-1, plan section 7) stays in the release for the path design, so the binding reports it as art no object uses.
  const RETAINED_ART: string[] = ['u2050.AdvancedFusionFurnace', 'u2050.AdvancedFusionFurnaceWreck', 'u2050.AnvilBroadcastMast', 'u2050.AnvilBroadcastMastWreck', 'u2050.AnvilBunker', 'u2050.AnvilBunkerWreck', 'u2050.AnvilRotaryGun', 'u2050.AnvilRotaryGunWreck', 'u2050.AssaultBison', 'u2050.AssaultBisonWreck', 'u2050.Barricade', 'u2050.BarricadeWreck', 'u2050.Bastion', 'u2050.BastionWreck', 'u2050.Bazaar', 'u2050.BazaarWreck', 'u2050.BroadcastCenter', 'u2050.BroadcastCenterWreck', 'u2050.BroadcastMast', 'u2050.BroadcastMastWreck', 'u2050.Bulwark', 'u2050.BulwarkWreck', 'u2050.CargoDrone', 'u2050.CargoDroneWreck', 'u2050.CarpetBomber', 'u2050.CarpetBomberWreck', 'u2050.CitadelBlockhouse', 'u2050.CitadelBlockhouseWreck', 'u2050.DropPadCrate', 'u2050.DropPadCrateWreck', 'u2050.Glare', 'u2050.GlareWreck', 'u2050.Glitch', 'u2050.HeavyTripwire', 'u2050.HeavyTripwireWreck', 'u2050.Kestrel', 'u2050.KestrelWreck', 'u2050.KilnEmpMine', 'u2050.KilnEmpMineWreck', 'u2050.KilnMine', 'u2050.KilnMineWreck', 'u2050.Lightwall', 'u2050.LightwallWreck', 'u2050.Lookout', 'u2050.LookoutWreck', 'u2050.Nova', 'u2050.NovaWreck', 'u2050.OverwatchGunship', 'u2050.OverwatchGunshipWreck', 'u2050.PartisanTrap', 'u2050.PartisanTrapWreck', 'u2050.PulseBattery', 'u2050.PulseBatteryWreck', 'u2050.Rabble', 'u2050.RebuildHole', 'u2050.RebuildHoleWreck', 'u2050.ReconDrone', 'u2050.ReconDroneWreck', 'u2050.RepairDrone', 'u2050.RepairDroneWreck', 'u2050.Rotor', 'u2050.SensorDrone', 'u2050.SensorDroneWreck', 'u2050.StrikeDrone', 'u2050.StrikeDroneWreck', 'u2050.Sweeper', 'u2050.VenomPartisan', 'u2050.VenomTick', 'u2050.VenomTickWreck', 'u2050.VenomWarren', 'u2050.VenomWarrenWreck', 'u2050.Warferry', 'u2050.WarferryWreck', 'u2050.Warren', 'u2050.WarrenWreck'];

  it('bind every entry (the helper objects have no model) to the art of their own id, with the wreck link where the index has one, the map\'s supply dock included', () => {
    const b = bindUnits(bindObjects, art, cfg);
    // the mines and the Partisan traps draw (the engine's stand-in) until the release has their models: their ids ARE the real art ids, so a release that carries them binds them with no edit here
    const waiting = STAND_INS.filter((id) => art.units[id] === undefined);
    expect(b.unbound).toEqual([...waiting, ...NULL_DIRECTIVE_NO_ART].sort());
    for (const id of STAND_INS) expect(b.noModel, id).not.toContain(id);
    expect(Object.keys(b.bindings).length).toBe(139); // merge of the Kiln track (131) and the Fray track (134), 128 on main: Fray F8/F9/F11 add Heap, Mirage, Gnat, Buzzard, Locust Gnat and the free Snare Post (+6); Kiln: // K10: the Cinder, on the Flint's model; K9: the Stoker, on the Breaker's model; K8: the Crucible, on the Anvil's model; O4: the four capturable map structures, bound to stand-in art until their own models land; with main's Audit and Veto (A7, pack u2050.null-directive-ext): 125; L4: the Strike Corridor's aircraft wears the Comet's art; U3: the Rookery wears the Longbow's art; U1: the Talon wears the Shrike's art and the Stratos the Ferry's; U2: the Canopy wears the Vigil's art; (the Caravan, FI-6c-13a, is bound to the Ark's art; the Ghost, FI-7 R2, to the Tick's) // the objects of the 2050 documents after the Zero Hour strip (FI-1) that have art, the Null Directive pieces and the stand-in mines included // merge with the Fray tree (132 on the Kiln track alone)
    expect(b.noModel).toEqual(['u2050.BlindRange', 'u2050.BlindSight', 'u2050.BreakerCharge', 'u2050.ContagionSeed', 'u2050.DeepBoreTrail', 'u2050.DroneCloudSwarm', 'u2050.Field_KilnBurnField', 'u2050.Field_Slag', 'u2050.Field_TrojanPulseField', 'u2050.FirebreakSegment', 'u2050.RelayDropAnchor', 'u2050.SensorStakeStake', 'u2050.Shot_ArtilleryShell', 'u2050.Shot_BallisticMissile', 'u2050.Shot_GuidedMissile', 'u2050.Shot_UnguidedRocket', 'u2050.SmokeLineSegment']);
    expect(b.unused).toEqual(RETAINED_ART);
    expect(b.bindings['u2050.Sabre']).toEqual({ art: 'u2050.Sabre', pack: 'u2050-argent', group: 'unit:u2050.Sabre', closeup: 'closeup:u2050.Sabre', wreck: 'u2050.SabreWreck', scale: 4.546 });
    expect(b.bindings['u2050.Warden']!.wreck).toBeNull(); // infantry leave no wreck
    expect(b.bindings['u2050.Warden']!.pack).toBe('u2050-argent');
    expect(b.bindings['u2050.Levy']!.pack).toBe('u2050-kiln');
    expect(b.bindings['u2050.Partisan']!.pack).toBe('u2050-fray');
    expect(b.bindings['u2050.DecoyHideout']).toBeUndefined(); // the decoys are cut with the Zero Hour strip (FI-1)
    expect(checkBindings(b, new Set(objects), art, { ...cfg.artOf, ...cfg.renamedArt, ...built.decoyArt })).toEqual([]);
  });

  it('no unit carries a tint: a tint marks a unit drawn on the model of another, and none is left (the Venom Warren and its trap are gone)', () => {
    const b = bindUnits(bindObjects, art, cfg);
    expect(Object.keys(b.bindings).filter((id) => b.bindings[id]!.tint !== undefined)).toEqual([]);
    expect(b.bindings['u2050.VenomPartisanTrap']).toBeUndefined();
  });

  it('binds the four general units to their own models (pack u2050-argent-generals, release 2026.12.13-4)', () => {
    const b = bindUnits(bindObjects, art, cfg);
    const of = (id: string) => { const x = b.bindings[id]!; return { art: x.art, pack: x.pack, wreck: x.wreck, scale: x.scale }; };
    expect(of('u2050.Talon')).toEqual({ art: 'u2050.Talon', pack: 'u2050-argent-generals', wreck: 'u2050.TalonWreck', scale: 6.216 });
    expect(of('u2050.Stratos')).toEqual({ art: 'u2050.Stratos', pack: 'u2050-argent-generals', wreck: 'u2050.StratosWreck', scale: 5.17 }); // art-scale.json override
    expect(of('u2050.Rookery')).toEqual({ art: 'u2050.Rookery', pack: 'u2050-argent-generals', wreck: 'u2050.RookeryWreck', scale: 4.151 });
    expect(of('u2050.Canopy')).toEqual({ art: 'u2050.Canopy', pack: 'u2050-argent-generals', wreck: 'u2050.CanopyWreck', scale: 5 }); // art-scale.json override
  });

  it('fits a stand-in on another model to its own footprint, times its own grow (which was once read under the other unit\'s id and lost, generals-kiln K8), and an object with its own model the same way', () => {
    const footprint = { shape: 'box', majorRadius: 20, minorRadius: 10, height: 10 };
    const small = { ...footprint, majorRadius: 5 };
    const unit = { pack: 'p', group: 'g', closeup: null };
    const index: ArtIndex = { ...clone(art), units: { 'u2050.A': unit, 'u2050.Own': unit }, extents: { 'u2050.A': [10, 2, 4], 'u2050.Own': [10, 2, 4] }, hulls: {} };
    const b = bindUnits(
      [{ id: 'u2050.A', cls: 'vehicle', footprint }, { id: 'u2050.Grown', cls: 'vehicle', footprint: small }, { id: 'u2050.Plain', cls: 'vehicle', footprint: small }, { id: 'u2050.Own', cls: 'vehicle', footprint }],
      index, { ...cfg, artOf: { 'u2050.Grown': 'u2050.A', 'u2050.Plain': 'u2050.A' }, grow: { 'u2050.Grown': 1.5, 'u2050.Own': 0.5 } });
    // 1.54 (Zero Hour's vehicle length over its footprint) x 40 / 10, and half of it for the small footprint
    expect(Object.fromEntries(Object.entries(b.bindings).map(([id, x]) => [id, x.scale]))).toEqual({ 'u2050.A': 6.16, 'u2050.Grown': 4.62, 'u2050.Plain': 3.08, 'u2050.Own': 3.08 });
  });

  it('an object with no art is reported, and art no object uses is reported', () => {
    const smaller: ArtIndex = clone(art);
    delete smaller.units['u2050.Mender'];
    delete smaller.units['u2050.MenderWreck'];
    smaller.units['u2050.Orphan'] = { pack: 'u2050-argent', group: 'unit:u2050.Orphan', closeup: null };
    const b = bindUnits(bindObjects, smaller, cfg);
    expect(b.unbound).toEqual([...STAND_INS.filter((id) => art.units[id] === undefined), ...NULL_DIRECTIVE_NO_ART, 'u2050.Mender'].sort());
    expect(b.unused).toEqual([...RETAINED_ART, 'u2050.Orphan'].sort());
  });

  it('a wreck link that points at nothing, a binding to the wrong art and a binding of a missing object are each named', () => {
    const b = clone(bindUnits(bindObjects, art, cfg));
    b.bindings['u2050.Sabre']!.wreck = 'u2050.SabreRubble';
    b.bindings['u2050.Ram']!.art = 'u2050.Sabre';
    b.bindings['u2050.Phantom'] = { art: 'u2050.Phantom', pack: 'u2050-argent', group: 'unit:u2050.Phantom', closeup: null, wreck: null, scale: 1 };
    const problems = checkBindings(b, new Set(objects), art);
    expect(problems).toContain('u2050.Sabre: wreck "u2050.SabreRubble" is not in the index');
    expect(problems).toContain('u2050.Ram: bound to "u2050.Sabre" (an object wears the art of its own id)');
    expect(problems).toContain('u2050.Phantom: bound, but the ruleset has no such object');
    expect(problems).toContain('u2050.Phantom: art "u2050.Phantom" is not in the index');
  });

  it('the committed art index is the shipped release\'s, when a release is built on this machine', async () => {
    const shipped = join(REPO, 'packs/2050-dist/index.json');
    if (!existsSync(shipped)) return; // the canonical checkout has it; a fresh clone does not
    const live = readArtIndex(shipped);
    expect(Object.keys(art.units)).toEqual(Object.keys(live.units));
    for (const id of Object.keys(live.units)) expect(art.units[id], id).toEqual(live.units[id]);
    expect(art.extents, 'the sizes of the models').toEqual(extentsOfRelease(shipped, await loadMeshoptDecoder()));
  });

  it('every bound model has a measured size, and drawn at its scale it sits on its footprint: as long as Zero Hour\'s ratio says, no taller than the height cap (samples of each faction and class)', () => {
    const b = bindUnits(bindObjects, art, cfg);
    const byId = new Map(bindObjects.map((o) => [o.id, o]));
    const seen = new Set<string>();
    for (const [id, bind] of Object.entries(b.bindings)) {
      const o = byId.get(id)!;
      if (cfg.overrides[bind.art] !== undefined || cfg.bulkTo?.[bind.art] !== undefined || cfg.heightTo?.[bind.art] !== undefined) { seen.add(`${bind.pack}/${o.cls}`); continue; } // a designed exception (overrides, bulkTo, heightTo) is outside the ratios on purpose
      const e = art.extents?.[bind.art]; // a decoy building is measured by the real building's model
      expect(e, `${id} has an extent`).toBeDefined();
      const [x, y, z] = e!;
      const world = { len: Math.max(x, z) * bind.scale, h: y * bind.scale };
      const fp = o.footprint;
      const k = (cfg.packs[bind.pack] ?? 1) * (cfg.grow?.[bind.art] ?? 1) * (bind.art === id ? 1 : cfg.grow?.[id] ?? 1) * (cfg.growClass?.[o.cls] ?? 1); // the pack's, the model's, (an object drawn on another's model) its own and its class's multipliers (visual only) on top of the fitted size
      if (o.cls === 'infantry') expect(world.h / fp.height / k, id).toBeCloseTo(cfg.ratios.infantry, 1);
      else {
        const full = 2 * Math.max(fp.majorRadius, fp.minorRadius);
        expect(world.len / full / k, `${id} length over footprint`).toBeLessThanOrEqual(cfg.ratios[o.cls] + 0.001);
        expect(world.len / full / k, `${id} is not lost on its footprint`).toBeGreaterThan(0.45);
        expect(world.h / fp.height / k, `${id} height over geometry`).toBeLessThanOrEqual(cfg.heightRatios[o.cls]! + 0.001);
      }
      seen.add(`${bind.pack}/${o.cls}`);
    }
    // each faction pack has every class it fields
    for (const pack of ['u2050-argent', 'u2050-kiln', 'u2050-fray']) for (const cls of ['infantry', 'vehicle', 'structure']) expect(seen.has(`${pack}/${cls}`), `${pack}/${cls}`).toBe(true);
    expect([...seen].some((s) => s.endsWith('/aircraft'))).toBe(true);
  });

  it('the Sabre is no longer 2 to 3 units against a 30 unit footprint: tens of units long, on a 30 by 20 footprint', () => {
    const b = bindUnits(bindObjects, art, cfg).bindings['u2050.Sabre']!;
    const [x] = art.extents!['u2050.Sabre']!;
    expect(x * b.scale).toBeGreaterThan(30);
    expect(x * b.scale).toBeLessThan(50);
  });

  it('a per-pack factor and a per-object override move the scale, a missing size falls back, and infantry are fitted by height', () => {
    const sabre = bindObjects.find((o) => o.id === 'u2050.Sabre')!;
    const e: [number, number, number] = [9.873, 4.452, 4.991];
    const plain = { ...cfg, packs: {} }; // measured with no pack multiplier
    const base = scaleOf(sabre, 'u2050-argent', e, plain);
    expect(scaleOf(sabre, 'u2050-argent', e, cfg)).toBeCloseTo(base, 2);
    expect(scaleOf(sabre, 'u2050-argent', e, { ...plain, packs: { 'u2050-argent': 2 } })).toBeCloseTo(base * 2, 2);
    expect(scaleOf(sabre, 'u2050-argent', e, { ...cfg, overrides: { 'u2050.Sabre': 7 } })).toBe(7);
    expect(scaleOf(sabre, 'u2050-argent', undefined, plain)).toBe(cfg.fallback);
    const man: BindObject = { id: 'x.Man', cls: 'infantry', footprint: { majorRadius: 4, minorRadius: 4, height: 8 } };
    expect(scaleOf(man, 'p', [1, 2, 30], cfg)).toBeCloseTo(((1.24 * 8) / 2) * 1.2, 2); // the wide pose does not shrink him
  });

  it('a per-object grow multiplies the fitted factor (an override too); only units are grown, since a structure\'s ruleset footprint is read off its drawn size', () => {
    const sabre = bindObjects.find((o) => o.id === 'u2050.Sabre')!;
    const e: [number, number, number] = [9.873, 4.452, 4.991];
    const plain = { ...cfg, packs: {}, grow: {} };
    const base = scaleOf(sabre, 'u2050-argent', e, plain);
    expect(scaleOf(sabre, 'u2050-argent', e, { ...plain, grow: { 'u2050.Sabre': 1.25 } })).toBeCloseTo(base * 1.25, 2);
    expect(scaleOf(sabre, 'u2050-argent', e, { ...plain, overrides: { 'u2050.Sabre': 4 }, grow: { 'u2050.Sabre': 1.5 } })).toBe(6);
    expect(scaleOf(sabre, 'u2050-argent', e, { ...plain, grow: { 'u2050.Ram': 2 } })).toBe(base);
    // the committed table: Null Directive units only (solar.io, 2026-12-12; 1.5x again 2026-12-17), each grown and none past 2.25 but the Decree
    const byId = new Map(bindObjects.map((o) => [o.id, o]));
    const grown = Object.entries(cfg.grow ?? {});
    expect(grown.length).toBeGreaterThan(0);
    for (const [id, f] of grown) {
      expect(byId.get(id)?.cls, id).not.toBe('structure');
      expect(f, id).toBeGreaterThan(1);
      expect(f, id).toBeLessThanOrEqual(id === 'u2050.Decree' ? 2.8 : 2.25); // N5: the Decree is the one building-scale unit, a third larger than the Writ's 2.1
    }
    const b = bindUnits(bindObjects, art, cfg).bindings;
    const [mx, my, mz] = art.extents!['u2050.Tote']!;
    expect(b['u2050.Tote']!.scale).toBeCloseTo(scaleOf(byId.get('u2050.Tote')!, 'u2050-null-directive', [mx, my, mz], { ...cfg, grow: {} }) * cfg.grow!['u2050.Tote']!, 2);
  });

  it('a building is drawn no bulkier than the Zero Hour model it replaces; never grown, and only the capped classes', () => {
    const hub: BindObject = { id: 'x.Hub', cls: 'structure', footprint: { majorRadius: 50, minorRadius: 50, height: 40 }, counterpart: { length: 100, width: 100, height: 50 } };
    const e: [number, number, number] = [10, 20, 10]; // at scale 10: 100 by 100 by 200, four times the counterpart's volume
    expect(bulkFactor(hub, e, 10, { ...cfg, bulkCap: ['structure'], bulkOf: 1 })).toBeCloseTo(1 / Math.cbrt(4), 6);
    expect(bulkFactor(hub, e, 10, { ...cfg, bulkCap: ['structure'], bulkOf: 0.8 })).toBeCloseTo(0.8 / Math.cbrt(4), 6);
    expect(bulkFactor(hub, e, 4, { ...cfg, bulkCap: ['structure'], bulkOf: 1 })).toBe(1); // 40 by 40 by 80 is smaller than Zero Hour's: left alone
    expect(bulkFactor(hub, e, 4, { ...cfg, bulkCap: ['structure'], bulkOf: 0.5 })).toBeCloseTo(0.5 / Math.cbrt(0.256), 6); // and held to half of it when asked
    expect(bulkFactor(hub, e, 10, { ...cfg, bulkCap: [] })).toBe(1);
    expect(bulkFactor({ ...hub, counterpart: undefined }, e, 10, { ...cfg, bulkCap: ['structure'] })).toBe(1);
    // in the committed bindings the Data Center (85 tall against Zero Hour's 43) is capped, a Sabre is not
    const b = bindUnits(bindObjects, art, cfg);
    expect(cfg.bulkCap).toEqual(['structure']);
    expect(cfg.bulkOf).toBe(0.8);
    expect(b.bindings['u2050.Sabre']!.scale).toBe(4.546);
  });

  it('an object fitted to its counterpart is drawn at that size, grown as well as shrunk (the Bandit, 6 long on a radius-2 footprint, against the Technical\'s 45)', () => {
    const z = (JSON.parse(readFileSync(join(REPO, 'tools/skin-art/skin2050_zh_sizes.json'), 'utf8')) as { units: Record<string, { length: number; width: number; height: number }> }).units;
    const bandit = { ...bindObjects.find((o) => o.id === 'u2050.Bandit')!, counterpart: z['u2050.Bandit'] };
    const [x, y, w] = art.extents!['u2050.Bandit']!;
    const s = scaleOf(bandit, 'u2050-fray', [x, y, w], cfg);
    const c = z['u2050.Bandit']!;
    const size = Math.cbrt(((Math.max(x, w) * s) / Math.max(c.length, c.width)) * ((Math.min(x, w) * s) / Math.min(c.length, c.width)) * ((y * s) / c.height));
    expect(size).toBeCloseTo(1, 2);
    expect(Math.max(x, w) * s).toBeGreaterThan(25);
    const wall = bindObjects.find((o) => o.id === 'u2050.KilnWall')!;
    expect(art.extents!['u2050.KilnWall']![1] * scaleOf(wall, 'u2050-kiln', art.extents!['u2050.KilnWall'], cfg)).toBeCloseTo(12, 1);
  });

  it('refuses an index that is neither an art index nor a content index', () => {
    expect(() => readArtIndex(join(REPO, 'tools/content/assignments.json'))).toThrow(/not a content index/);
    void readFileSync;
  });
});

describe('art index of a release with map props', () => {
  it('leaves out prop:<Name> groups (drawn by the prop layer at world scale, never bound or footprint-fitted) and keeps every unit', async () => {
    const { artIndexOf } = await import('../bind-units');
    const art = artIndexOf({
      schema: 'gen.content-index/0', game: '2050', version: 'test', engine: '1.0', packs: {}, groups: {},
      units: {
        'u2050.Sabre': { pack: 'u2050-argent', group: 'unit:u2050.Sabre', closeup: 'closeup:u2050.Sabre' },
        'u2050.prop.TreePine': { pack: 'u2050-props', group: 'prop:TreePine', family: 'trees' },
        'u2050.bridge.Span': { pack: 'u2050-props', group: 'prop:bridge.Span', family: 'bridge' },
      },
    } as never);
    expect(Object.keys(art.units)).toEqual(['u2050.Sabre']);
    expect(art.units['u2050.Sabre']).toEqual({ pack: 'u2050-argent', group: 'unit:u2050.Sabre', closeup: 'closeup:u2050.Sabre' });
  });
});
