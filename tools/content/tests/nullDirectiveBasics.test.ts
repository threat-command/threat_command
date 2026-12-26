// The Null Directive basics (2026-11-11 review, step 1): a detector (Audit), an anti-air structure (Veto), a list of sciences for its ranks, and the content that does nothing yet kept out of the
// player's reach (assignments.json `hidden`). Data-level checks on the built 2050 rules; the behaviour is proved by the scenarios detector-audit and aa-veto.
import { describe, expect, it } from 'vitest';
import { entriesOf, objectOf, toolchain } from './helpers';

type Any = Record<string, any>;
const slotsOf = (set: string): string[] => (entriesOf(toolchain().built, 'commandSets').find((s) => s['id'] === set) as Any).slots.map((s: Any) => s.command);
const comp = (id: string, type: string): Any | undefined => (objectOf(toolchain().built, id).components as Any[]).find((c) => c.type === type);

describe('Audit (detector)', () => {
  it('is a $350 unarmed Null Directive infantry built at the Fabricator, drawing 1 power, in the roster', () => {
    const { built } = toolchain();
    const o = objectOf(built, 'u2050.Audit');
    expect(o.faction).toBe('u2050.FactionNullDirective');
    expect(o.cost.money).toBe(350);
    expect(slotsOf('u2050.Set_Fabricator')).toContain('u2050.Cmd_TrainAudit');
    expect(comp('u2050.Audit', 'powerUpkeep')!.config.draw).toBe(1);
    expect(built.roster.objects).toContain('u2050.Audit');
    expect(o.weaponSets).toEqual([]);
  });

  it('detects stealth over 300, wider than its own 260 vision', () => {
    expect(comp('u2050.Audit', 'stealthDetector')!.config.detectionRange).toBe(300);
    expect(objectOf(toolchain().built, 'u2050.Audit').vision.range).toBe(260);
  });
});

describe('Veto (anti-air structure)', () => {
  it('is an $800 defence built by the Assembler, armed with the anti-air missile, and goes offline in a deep brown-out like the Sentinel', () => {
    const { built } = toolchain();
    const o = objectOf(built, 'u2050.Veto');
    expect(o.cost.money).toBe(800);
    expect(o.weaponSets[0].weapons[0].ref).toBe('u2050.Weapon_AaMissile');
    expect(slotsOf('u2050.Set_Assembler')).toContain('u2050.Cmd_BuildVeto');
    expect(built.roster.objects).toContain('u2050.Veto');
    const w = (entriesOf(built, 'weapons') as Any[]).find((x) => x['id'] === 'u2050.Weapon_AaMissile')!;
    expect(w.targets).toContain('airborneVehicle');
    expect(o.kinds).toContain('powered');
  });
});

describe('Null Directive sciences', () => {
  it('has a purchase set at each of its four levels (ranks 2 to 5, N9), the power sciences the cards grant exist, and the old promotion science Stalker Firmware is a trait card now', () => {
    const f = (entriesOf(toolchain().built, 'factions') as Any[]).find((x) => x['id'] === 'u2050.FactionNullDirective')!;
    expect(f.purchaseScienceSets.map((p: Any) => p.rank).sort()).toEqual([2, 3, 4, 5]);
    const sci = new Set((entriesOf(toolchain().built, 'sciences') as Any[]).map((s) => s['id'] as string));
    for (const id of ['LeanDraw', 'Overclock', 'RapidPrintSurge', 'FinalNotice', 'Foreclosure']) expect(sci.has(`u2050.Science_${id}`), id).toBe(true);
    expect(sci.has('u2050.Science_StalkerFirmware'), 'a trait card now: Science_Card_Standard_R2_StalkerFirmware').toBe(false);
    expect(sci.has('u2050.Science_Card_Standard_R2_StalkerFirmware')).toBe(true);
    expect(sci.has('u2050.Science_Reroute'), 'Reroute was removed (2026-11-25)').toBe(false);
    for (const id of ['Overclock1', 'Overclock2', 'Overclock3', 'Reclaim1', 'Reclaim2', 'Reclaim3', 'Surge']) expect(sci.has(`u2050.Science_${id}`), id).toBe(false); // the old three-level sciences went
    const powers = (entriesOf(toolchain().built, 'specialPowers') as Any[]).map((p) => p['id'] as string);
    for (const id of ['Reclaim', 'Surge']) expect(powers.some((p) => p.startsWith(`u2050.Power_${id}`)), id).toBe(false);
  });

  it('the AI buys one card a rank from one of three sets drawn per game (N9: Standard ladder cards; N11 tunes them) and fields an Audit', () => {
    const plan = (entriesOf(toolchain().built, 'skirmishAi') as Any[]).find((p) => String(p['id']).toLowerCase().includes('null'))!;
    expect(plan['sideInfo']['skillSets']).toEqual([
      ['u2050.Science_Card_Standard_R2_StalkerFirmware', 'u2050.Science_Card_Standard_R3_ReactorOverclock', 'u2050.Science_Card_Standard_R4_NullLongOptics', 'u2050.Science_Card_Standard_R5_NullFieldCommand'],
      ['u2050.Science_Card_Standard_R2_LeanDraw', 'u2050.Science_Card_Standard_R3_HardenedChassis', 'u2050.Science_Card_Standard_R4_DeepReactors', 'u2050.Science_Card_Standard_R5_OverclockedWeapons'],
      ['u2050.Science_Card_Standard_R2_EfficientCores', 'u2050.Science_Card_Standard_R3_RapidPrint', 'u2050.Science_Card_Standard_R4_TapMastery', 'u2050.Science_Card_Standard_R5_ZeroDraw'],
    ]); // ai-roster D2: every card is in some set
    expect(JSON.stringify(plan)).toContain('u2050.Audit');
  });
});

describe('content hidden until it works', () => {
  // the Jack was hidden until its Override returned (FI-6c-3); the upgrades the strip removed are deleted, not hidden
  const HIDDEN = ['u2050.Caravan', 'u2050.Ghost', 'u2050.SnarePostFree']; // N8: the Decree is Colossus's and the Batch Swarm's and the Lien Grid's, no longer hidden; F11: the free Snare Post is made by a Ghost Cell Camp, never bought; // the Caravan (FI-6c-13a) is built by packing a Cache, never bought; the Ghost (FI-7 R2) is made by the Ghost Army power, never bought
  it('the report lists the one, with a reason', () => {
    const { built } = toolchain();
    expect(built.report.hidden.map((h) => h.id).sort()).toEqual([...HIDDEN].sort());
    for (const h of built.report.hidden) expect(h.reason.length, h.id).toBeGreaterThan(20);
  });

  it('the hidden objects are not buildable and are not in the roster; the two upgrades have no button and are not in the roster', () => {
    const { built } = toolchain();
    for (const id of HIDDEN) expect(objectOf(built, id).buildable, id).toBe('no');
    const buttons = (entriesOf(built, 'commandSets') as Any[]).flatMap((s) => s.slots.map((x: Any) => x.command as string));
    for (const c of ['u2050.Cmd_UpgradePenetratorWarheads', 'u2050.Cmd_UpgradeCorrosiveShells']) expect(buttons, c).not.toContain(c);
    for (const id of HIDDEN) expect([...built.roster.objects, ...built.roster.upgrades], id).not.toContain(id);
  });

  it('upgrades that work are untouched: the Argent Ops Center still sells its Logistics AI, and the Fray Compound no longer sells the removed Corrosive Shells', () => {
    expect(slotsOf('u2050.Set_OpsCenter')).toContain('u2050.Cmd_UpgradeLogisticsAI');
    expect(slotsOf('u2050.Set_Workshop')).not.toContain('u2050.Cmd_UpgradeCorrosiveShells');
  });
});
