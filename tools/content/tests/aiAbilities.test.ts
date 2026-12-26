// Phase J: the 2050 skirmish AI plans use the abilities of Phases A to G: they buy the promotion sciences and the upgrades, fire the special powers, and never ask for a unit that waits
// for a promotion they have not bought. The behaviour in a match is the scenario u2050.ai-abilities-3p (tools/content/tests/scenario.test.ts); this file is the shape of the plans.
import { describe, expect, it } from 'vitest';
import type { SkirmishAiEntryV3 } from '@threat-command/packs';
import { buildPlan, loadBuildOrder } from '../build-ai';
import { planProblems } from '../content';
import { clone, entriesOf, REPO, toolchain } from './helpers';

describe('the plans use the abilities (Phase J)', () => {
  const { built, lib, models } = toolchain();
  const plans = entriesOf(built, 'skirmishAi') as unknown as SkirmishAiEntryV3[];
  const objects = new Map(entriesOf(built, 'objects').map((o) => [String(o['id']), o as Record<string, any>]));
  const upgrades = new Map(entriesOf(built, 'upgrades').map((u) => [String(u['id']), u as Record<string, any>]));
  const sciences = new Set(entriesOf(built, 'sciences').map((s) => String(s['id'])));
  const commands = new Map(entriesOf(built, 'commands').map((c) => [String(c['id']), c as Record<string, any>]));
  const sets = new Map(entriesOf(built, 'commandSets').map((s) => [String(s['id']), s as Record<string, any>]));
  const conditions = (p: SkirmishAiEntryV3, kind: string) => p.scripts.flatMap((s) => s.when.flat().filter((c) => c.kind === kind).map((c) => ({ script: s.name, args: c.args as unknown[] })));
  const actions = (p: SkirmishAiEntryV3, kind: string) => p.scripts.flatMap((s) => s.then.filter((a) => a.kind === kind).map((a) => ({ script: s.name, args: a.args as unknown[] })));

  it('every plan buys sciences from one skill set of real sciences, researches player upgrades, and fires powers', () => {
    expect(plans.length).toBe(16); // Argent's Standard plan and its three generals', Fray, Kiln's Standard plan and its three generals' (K12), Null Directive
    // Null Directive has no sciences and no area power: it buys one player upgrade, the Hack Uplink, and launches the Hack with `skirmishFireHack` once its Mites are inside the Core
    const nd = plans.find((p) => p.id === 'u2050.FactionNullDirective')!;
    expect(actions(nd, 'buildUpgrade').map((a) => a.args[0])).toEqual(['u2050.Upgrade_HackUplink', 'u2050.Upgrade_EscalationProtocol', 'u2050.Upgrade_FirewallI', 'u2050.Upgrade_GridLease']);
    expect(actions(nd, 'skirmishFireSpecialPowerAtMostCost').length).toBe(0);
    expect(actions(nd, 'skirmishFireHack')).toEqual([{ script: 'Fire Hack', args: ['u2050.Power_Hack', 'production', 6] }]);
    // ... and the Blackout: asked for only when three of its units are fighting within 450 of an enemy structure
    expect(actions(nd, 'skirmishFireBlackout')).toEqual([{ script: 'Fire Blackout', args: ['u2050.Power_Blackout', 3, 450] }]);
    expect(conditions(nd, 'specialPowerReady').some((c) => c.script === 'Fire Hack' && c.args[0] === 'u2050.Power_Hack')).toBe(true);
    for (const p of plans.filter((x) => x !== nd)) {
      // FI-7 close-out: each plan buys two cards from its build order's `sciences` list (one skill set, or several of which one is drawn per game), real sciences (`purchases` stays off, so the doctrine does not choose them) (2026-12-12 ai-roster: Fray draws Scrap Rain or Ghost Army as its card of level 1, Kiln and Argent one of four sets, so the sets are all listed; the build orders' `sciences` lists are the source)
      const cards = ({ 'u2050.FactionArgent': [['u2050.Science_Card_Standard_R2_RelayDrop', 'u2050.Science_Card_Standard_R3_Hardline', 'u2050.Science_Card_Standard_R4_HardenedPlating', 'u2050.Science_Card_Standard_R5_LinkedFire'], ['u2050.Science_Card_Standard_R2_Blind', 'u2050.Science_Card_Standard_R3_Recall', 'u2050.Science_Card_Standard_R4_LongOptics', 'u2050.Science_Card_Standard_R5_Overclock'], ['u2050.Science_Card_Standard_R2_RelayDrop', 'u2050.Science_Card_Standard_R3_Recall', 'u2050.Science_Card_Standard_R4_RapidAssembly', 'u2050.Science_Card_Standard_R5_FieldCommand'], ['u2050.Science_Card_Standard_R2_Blind', 'u2050.Science_Card_Standard_R3_Hardline', 'u2050.Science_Card_Standard_R4_HardenedPlating', 'u2050.Science_Card_Standard_R5_FieldCommand'], ['u2050.Science_Card_Standard_R2_WideMesh', 'u2050.Science_Card_Standard_R3_VeteranCrews', 'u2050.Science_Card_Standard_R4_LongOptics', 'u2050.Science_Card_Standard_R5_LinkedFire']], 'u2050.FactionKiln': [['u2050.Science_Card_Standard_R2_CoolantBurst', 'u2050.Science_Card_Standard_R3_Stoke', 'u2050.Science_Card_Standard_R4_ForgedPlating', 'u2050.Science_Card_Standard_R5_WhiteHeat'], ['u2050.Science_Card_Standard_R2_SmokeLine', 'u2050.Science_Card_Standard_R3_Conscription', 'u2050.Science_Card_Standard_R4_StandardLongBarrels', 'u2050.Science_Card_Standard_R5_BloodedCrews'], ['u2050.Science_Card_Standard_R2_HotStart', 'u2050.Science_Card_Standard_R3_DeepSinks', 'u2050.Science_Card_Standard_R4_LineSpeed', 'u2050.Science_Card_Standard_R5_Firewalkers']], 'u2050.FactionFray': [['u2050.Science_Card_Standard_R2_ScrapRain', 'u2050.Science_Card_Standard_R3_BoltOn', 'u2050.Science_Card_Standard_R4_WeldedPlating', 'u2050.Science_Card_Standard_R5_FrayFieldCommand'], ['u2050.Science_Card_Standard_R2_GhostArmy', 'u2050.Science_Card_Standard_R3_CheapKits', 'u2050.Science_Card_Standard_R4_FrayLongBarrels', 'u2050.Science_Card_Standard_R5_HairTrigger'], ['u2050.Science_Card_Standard_R2_SalvageCrews', 'u2050.Science_Card_Standard_R3_FraySeasonedCrews', 'u2050.Science_Card_Standard_R4_QuickBuilds', 'u2050.Science_Card_Standard_R5_ScrapKings']] } as Record<string, string[][]>)[p.id];
      // A1a: Argent's Standard plan holds the Standard ladder's cards; a general's plan holds one card of each rank of that general's own ladder
      if (p.general === undefined) expect(p.sideInfo.skillSets, p.id).toEqual(cards); // K13: Kiln's generals have their own ladders now, so their plans take the else branch
      else {
        const ladder = p.general.replace('u2050.Upgrade_General', '');
        expect(p.sideInfo.skillSets.length, p.general).toBeGreaterThanOrEqual(3);
        for (const set of p.sideInfo.skillSets) expect(set.map((c: string) => c.replace(/^u2050\.Science_Card_/, '').replace(/_[^_]+$/, '')), `${p.general} ${set}`).toEqual([`${ladder}_R2`, `${ladder}_R3`, `${ladder}_R4`, `${ladder}_R5`]);
      }
      const ups = actions(p, 'buildUpgrade');
      // Fray buys no player upgrade: its Bazaar list was replaced by scrap kits, fitted by hand (FI-4)
      expect(ups.length, p.id).toBeGreaterThanOrEqual(({ 'u2050.FactionArgent': 1, 'u2050.FactionKiln': 1, 'u2050.FactionFray': 0 } as Record<string, number>)[p.id] ?? 0);
      for (const u of ups) expect(upgrades.get(String(u.args[0]))?.['type'], String(u.args[0])).toBe('player'); // the AI's buildUpgrade ignores an object upgrade
      const fires = actions(p, 'skirmishFireSpecialPowerAtMostCost');
      expect(fires.length, p.id).toBe(0); // no plan script fires a power from skirmishFireSpecialPowerAtMostCost: the superweapons go through the doctrine (FI-7 S2: the Deep Bore is fired by doctrine/deepBore.ts)
      // each fire script waits for the same power to be ready
      for (const f of fires) expect(conditions(p, 'specialPowerReady').some((c) => c.script === f.script && c.args[0] === f.args[0]), f.script).toBe(true);
    }
  });

  it('only Fray launches the Nomad\'s jet pack, with the draft limit of one basic defence, once its power is ready', () => {
    for (const p of plans) {
      const jets = actions(p, 'skirmishFireJetPack');
      if (p.id !== 'u2050.FactionFray') { expect(jets, p.id).toEqual([]); continue; }
      expect(jets).toEqual([{ script: 'Fire NomadJetPack', args: ['u2050.Ability_NomadJetPack', 400] }]);
      expect(conditions(p, 'specialPowerReady').some((c) => c.script === 'Fire NomadJetPack' && c.args[0] === 'u2050.Ability_NomadJetPack')).toBe(true);
      expect(actions(p, 'skirmishFireSpecialPowerAtMostCost').some((a) => a.args[0] === 'u2050.Ability_NomadJetPack')).toBe(false); // never the most-valuable-spot action: that is the base core
    }
  });

  it('the Fray Nomad waits with the home guard until his jet pack is ready: his attack hook needs the power ready, and no other team recruits him', () => {
    const fray = plans.find((p) => p.id === 'u2050.FactionFray')!;
    const hero = fray.teams.find((t) => t.name.endsWith('Wave Hero'))!;
    expect(hero.genericHooks).toEqual(['Attack Hook Wave Hero']);
    expect(hero.recruitable).toBe(false);
    expect(hero.onCreate).toBe('Guard Inner');
    const hook = fray.scripts.find((s) => s.name === 'Attack Hook Wave Hero')!;
    expect(hook.when).toHaveLength(1);
    expect(hook.when[0]!.map((c) => c.kind)).toEqual(['flag', 'teamHasUnits', 'specialPowerReady']);
    expect(hook.when[0]![2]!.args).toEqual(['u2050.Ability_NomadJetPack']);
    // every other team of every plan keeps the plain hook (or none), so nothing else is held
    // the Ark's Wave Assault team has its own hook, which boards its riders before the march and does not wait on the pack
    for (const p of plans) for (const t of p.teams) if (t !== hero && !(p.id === 'u2050.FactionFray' && t.name.endsWith('Wave Hero'))) {
      const own = p.id === 'u2050.FactionFray' && t.name.endsWith(' Wave Assault') ? 'Attack Hook Wave Assault' : 'Attack Hook';
      expect(t.genericHooks.every((h) => h === own), `${p.id} ${t.name}`).toBe(true);
    }
  });

  it('the jet pack fires on the power alone: a Nomad kept home is still wanted once the enemy headquarters is down', () => {
    const fray = plans.find((p) => p.id === 'u2050.FactionFray')!;
    const fire = fray.scripts.find((s) => s.name === 'Fire NomadJetPack')!;
    expect(fire.when.map((g) => g.map((c) => c.kind))).toEqual([['specialPowerReady', 'counter']]);
  });

  it('every upgrade a plan buys is sold by a structure that has a production queue, so the AI (and a player) can research it there', () => {
    let checked = 0;
    for (const p of plans) {
      for (const u of actions(p, 'buildUpgrade')) {
        const id = String(u.args[0]);
        const sellers = [...objects.values()].filter((o) => (sets.get(String(o['commandSet']))?.['slots'] as { command: string }[] | undefined)?.some((s) => commands.get(s.command)?.['action'] === 'playerUpgrade' && commands.get(s.command)?.['upgrade'] === id));
        expect(sellers.length, id).toBeGreaterThan(0);
        for (const o of sellers) expect((o['components'] as { type: string }[]).some((c) => c.type === 'production'), `${String(o['id'])} sells ${id}`).toBe(true);
        // and the script asks only once a structure that sells it stands
        const script = p.scripts.find((s) => s.name === u.script)!;
        const waits = script.when.flat().filter((c) => c.kind === 'builtByPlayer').map((c) => String(c.args[0]));
        expect(sellers.some((o) => waits.includes(String(o['id']))), `${u.script} waits for a seller`).toBe(true);
        checked++;
      }
    }
    expect(checked).toBe(91); // K12: Kiln's three general plans buy 7, 7 and 6 upgrades (Ironclad has no Airstrip, so no Aircraft Plating: +20). A1a: Argent's four plans (Standard, Skyward, Hardlight, Netrunner) buy 8 upgrades each, Fray 4, Kiln 7, Null Directive 4; before that 21: ai-roster upgrades: +7 (Argent Capacitor Banks, Seer Lenses, Seeker Missiles, Mesh Firewall I; Fray Scrambler I; Kiln Claim Crews, Air Gap I); before that 14: 2026-12-12 roster item 1: Null Directive Firewall I at the Core (a money sink once the Blackout is saved for); ai-roster D2: Kiln Heat Sinks and Coolant at the Forge Works, Aircraft Plating at the Airstrip; Track E: Null Directive Grid Lease at the Reactor; Track C: Kiln Overdrive at the Forge Works; // Argent 2: Tungsten Rounds at the Foundry; // Argent 1 (FI-6: Graphene Plating and Combat Uplink went), Kiln 1, Fray 3 (Tow Winch, Quick Hitch and Hard Cover at the Workshop, FI-6c-AI B; scrap kits replaced its Bazaar upgrades) and the Null Directive's Hack Uplink and Escalation Protocol
  });

  it('the seven units whose rank gates solar.io removed (Vigil, Needle, Pyre, Sling, Shade, Magpie, Jack) wait on no science and no promotion', () => {
    for (const name of ['Vigil', 'Needle', 'Pyre', 'Sling', 'Shade', 'Magpie', 'Jack']) {
      const prereqs = (objects.get(`u2050.${name}`)?.['prerequisites'] ?? []) as { science?: string }[];
      expect(prereqs.some((x) => x.science !== undefined), name).toBe(false);
    }
  });

  it('the plan validator names a science or a power the ruleset does not have', () => {
    const plan = clone(plans.find((p) => p.id === 'u2050.FactionNullDirective')) as any;
    plan.sideInfo.skillSets.push(['u2050.Science_Nothing']);
    plan.scripts.find((s: any) => s.name === 'Fire Hack').when.flat().find((c: any) => c.kind === 'specialPowerReady').args[0] = 'u2050.Power_Nothing';
    plan.scripts.find((s: any) => s.name === 'Fire Blackout').when[0].push({ kind: 'acquiredScience', args: ['u2050.Science_Ghost'] });
    const problems = planProblems(built, [plan]).join('\n');
    expect(problems).toContain('"u2050.Science_Nothing" is not a science of the ruleset');
    expect(problems).toContain('specialPowerReady names "u2050.Power_Nothing"');
    expect(problems).toContain('acquiredScience names "u2050.Science_Ghost"');
  });

  it('Argent, Kiln and Fray build no hacker team, buy no hack uplink and launch no hack (FI-8 C4b: the hack did not pay for its hackers)', () => {
    for (const id of ['u2050.FactionArgent', 'u2050.FactionKiln', 'u2050.FactionFray']) {
      const p = plans.find((x) => x.id === id)!;
      expect(p.teams.filter((t) => t.name.endsWith(' Hackers')), id).toEqual([]);
      expect(actions(p, 'buildUpgrade').map((a) => String(a.args[0])).filter((u) => u.endsWith('Uplink')), id).toEqual([]);
      expect(actions(p, 'skirmishFireHack'), id).toEqual([]);
    }
  });

  it('a build order that names the structure of an upgrade the faction does not have is refused', () => {
    const order = clone(loadBuildOrder(REPO, 'argent'));
    order.upgrades!.find((u) => u.name === 'Logistics AI')!.structure = 'barracks';
    expect(() => buildPlan(models.find((m) => m.slug === 'argent')!, order, lib)).toThrow(/upgrade "Logistics AI": "barracks" is not an entry/);
  });
});
