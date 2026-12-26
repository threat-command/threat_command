// Upgrade price tiers, superweapon prices and reloads, and the six renames (review step 2 task U, plan sections 4.2 and 4.3). Expected numbers are written out, not read from assignments.json.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPlans } from '../build-ai';
import { buildRules } from '../build-rules';
import { loadArchetypes } from '../lib/archetypes';
import { FACTIONS, loadFactionDoc } from '../lib/factionDocs';
import { buildModel, loadAssignments, ModelError } from '../lib/model';
import type { Assignments } from '../lib/model';
import { clone, entriesOf, objectOf, REPO, toolchain } from './helpers';

type Any = Record<string, any>;
const upgrade = (id: string): Any => entriesOf(toolchain().built, 'upgrades').find((u) => u['id'] === `u2050.Upgrade_${id}`) as Any;
const power = (id: string): Any => entriesOf(toolchain().built, 'specialPowers').find((p) => p['id'] === `u2050.Power_${id}`) as Any;

describe('upgrade price tiers', () => {
  it('a unit kit or payload upgrade costs $400 and 20 s (Scrap Shrouds)', () => {
    for (const id of ['ScrapShrouds']) expect(upgrade(id).cost, id).toMatchObject({ money: 400, buildTimeSec: 20 });
  });
  it('a faction line upgrade costs $850 and 35 s', () => {
    for (const id of ['PlasmaInjectors', 'SeekerMissiles', 'RailRotors']) expect(upgrade(id).cost, id).toMatchObject({ money: 850, buildTimeSec: 35 });
  });
  it('a doctrine upgrade costs $1,600 and 60 s', () => {
    for (const id of ['LogisticsAI']) expect(upgrade(id).cost, id).toMatchObject({ money: 1600, buildTimeSec: 60 });
  });
  it('firewalls cost $700 and $1,200; uplinks stay $1,500 (Escalation Protocol is $2,000)', () => {
    for (const id of ['MeshFirewallI', 'AirGapI', 'ScramblerI', 'FirewallI']) expect(upgrade(id).cost.money, id).toBe(700);
    for (const id of ['MeshFirewallII', 'AirGapII', 'ScramblerII', 'FirewallII']) expect(upgrade(id).cost.money, id).toBe(1200);
    for (const id of ['MeshUplink', 'WireUplink', 'StreetUplink', 'HackUplink']) expect(upgrade(id).cost.money, id).toBe(1500);
    expect(upgrade('EscalationProtocol').cost, 'EscalationProtocol').toMatchObject({ money: 2000, buildTimeSec: 45 });
  });
  it('the scrap kits carry no money price and no build time (scrap only)', () => {
    for (const id of ['FlakPod', 'Plow', 'WeldRig']) expect(upgrade(id).cost, id).toMatchObject({ money: 0, buildTimeSec: 0 });
  });
  it('a price for an upgrade the document does not sell, or a tier that does not exist, is a build error', () => {
    const docs = Object.fromEntries(FACTIONS.map((s) => [s, loadFactionDoc(REPO, s)])) as Parameters<typeof buildModel>[0];
    const edited = (edit: (a: Assignments) => void): Assignments => { const a = clone(loadAssignments(REPO)); edit(a); return a; };
    expect(() => buildModel(docs, edited((a) => { (a.factions['argent'] as Any).upgradePrices['No Such Upgrade'] = 'kit'; }))).toThrow(ModelError);
    expect(() => buildModel(docs, edited((a) => { (a.factions['fray'] as Any).upgradePrices['Scrap Shrouds'] = 'platinum'; }))).toThrow(/platinum/);
    const lib = loadArchetypes();
    const ok = buildModel(docs, loadAssignments(REPO));
    expect(buildRules({ lib, models: ok, plans: buildPlans(REPO, ok, lib, [...FACTIONS]) }).files['upgrades']!.entries.length).toBe(43); // hacking-roster B8: the four Tap-clearing upgrades left. Earlier: // C1: Ablative Airframes; Fray's scrap refits: Flak Pod, Plow and Weld Rig replace Flak, Piercer, HE, Plating and Patch kits (47); Track E: Grid Lease; Track C: Kiln Overdrive; // Tungsten Rounds; // FI-6: Argent loses Sealed Suits, Graphene Plating, Drone Hardening, Combat Uplink and Decoy Swarm; FI-7 F0 removed the Hammerfall upgrade; // FI-6c-13a added Quick Hitch; FI-6c-4 added Tow Winch; FI-6c-2: Hard Cover; FI-6c-1 took the HE and Blight Payloads; Base Stealth (the open map, docs/plans/base-shield.md) the 49th; Claim Crews (FI-6b-2) the 48th; FI-6b-1 took Shrapnel Mines, EMP Mines and the two Orbital Taps; after the strip (Seer Lenses, FI-5a, is the 46th; the four flush upgrades of FI-5b are the 47th to 50th; Capacitor Banks, FI-6a-1, the 51st): the Zero Hour kit lines are gone, the scrap kits and the Coolant and Heat Sinks rows (FI-2, FI-4) are in // C2: Swarm Expansion; Track E: Grid Lease; Track C: Kiln Overdrive; // Tungsten Rounds; // FI-6: Argent loses Sealed Suits, Graphene Plating, Drone Hardening, Combat Uplink and Decoy Swarm; FI-7 F0 removed the Hammerfall upgrade; // FI-6c-13a added Quick Hitch; FI-6c-4 added Tow Winch; FI-6c-2: Hard Cover; FI-6c-1 took the HE and Blight Payloads; Base Stealth (the open map, docs/plans/base-shield.md) the 49th; Claim Crews (FI-6b-2) the 48th; FI-6b-1 took Shrapnel Mines, EMP Mines and the two Orbital Taps; after the strip (Seer Lenses, FI-5a, is the 46th; the four flush upgrades of FI-5b are the 47th to 50th; Capacitor Banks, FI-6a-1, the 51st): the Zero Hour kit lines are gone, the scrap kits and the Coolant and Heat Sinks rows (FI-2, FI-4) are in
  });
});

describe('superweapons', () => {
  it('prices: Orbital Lance 4,400, Deep Bore (the Fusion Silo) 5,600, Hailstorm 4,200, Blackout 3,500', () => {
    expect([objectOf(toolchain().built, 'u2050.OrbitalLance').cost.money, objectOf(toolchain().built, 'u2050.FusionSilo').cost.money, objectOf(toolchain().built, 'u2050.Hailstorm').cost.money, objectOf(toolchain().built, 'u2050.Blackout').cost.money]).toEqual([4400, 5600, 4200, 3500]);
  });
  it('reloads: Drone Cloud 270 s, Deep Bore 300 s, Contagion 210 s, Blackout 150 s', () => {
    expect([power('DroneCloud').reloadMs, power('DeepBore').reloadMs, power('Contagion').reloadMs, power('Blackout').reloadMs]).toEqual([270000, 300000, 210000, 150000]);
  });
});

describe('the six renames', () => {
  const labels = (): Set<string> => {
    const strings = JSON.parse(readFileSync(join(REPO, 'content/packs/u2050-rules/ui/strings/en.json'), 'utf8')).strings as { value: string }[];
    return new Set([...entriesOf(toolchain().built, 'upgrades'), ...entriesOf(toolchain().built, 'objects')].map((e) => String((e as Any).label ?? '')).concat(strings.map((e) => e.value)));
  };
  it('the new names are in the ruleset and the Zero Hour ones are not', () => {
    const l = labels();
    for (const n of ['Scrap Shrouds', 'Flak Pod', 'Plow', 'Weld Rig']) expect(l.has(n), n).toBe(true);
    for (const n of ['Booby Trap', 'Camo Netting', 'Junk Repair', 'Scout Drone', 'Ambush', 'Sneak Attack', 'Rigged Doors']) expect(l.has(n), n).toBe(false);
  });
  it('the ids follow the names', () => {
    expect(upgrade('ScrapShrouds')).toBeDefined();
    expect(power('Uprising')).toBeUndefined(); // FI-7 F0: the power went; its card name is a deferred placeholder now
    expect(power('Breakout')).toBeUndefined();
    expect(power('Ambush')).toBeUndefined();
  });
});
