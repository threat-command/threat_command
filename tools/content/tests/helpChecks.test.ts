// The three checks on what the Field Manual promises (tools/content/lib/helpChecks.ts), run against the rules the toolchain builds. The three named tests fail on any fault that
// is not in tools/content/help-known-faults.json (faults solar.io has not ruled on); the last block proves each check finds a planted fault and that a stale allow-list line fails.
import { describe, expect, it } from 'vitest';
import { FACTIONS, loadFactionDoc } from '../lib/factionDocs';
import type { Fault, KnownFault } from '../lib/helpChecks';
import { allFaults, buttonFaults, counterFaults, judge, leaveOut, leftOutProblems, owedProblems, readKnownFaults, readLeftOut, readOwed, twiceFaults } from '../lib/helpChecks';
import type { RulesFiles } from '../lib/rulesFacts';
import { RulesFacts } from '../lib/rulesFacts';
import { REPO, clone, toolchain } from './helpers';

const loaded = FACTIONS.map((s) => loadFactionDoc(REPO, s));
const docs = leaveOut(loaded, readLeftOut(REPO)); // what the manual lists
type Files = Record<string, { entries: Record<string, any>[] }>; // eslint-disable-line @typescript-eslint/no-explicit-any
const files = (): Files => clone(toolchain().built.files) as unknown as Files;
const notEncoded = (): { id: string; ability: string; reason: string }[] => toolchain().built.report.notEncoded.abilities;
const known = readKnownFaults(REPO);
const unlisted = (found: readonly Fault[]): string[] => found.filter((f) => !known.some((k) => k.check === f.check && k.key === f.key)).map((f) => `${f.message} [${f.check}:${f.key}]`);
const entry = (f: Files, kind: string, id: string): Record<string, any> => f[kind]!.entries.find((e) => e['id'] === id)!; // eslint-disable-line @typescript-eslint/no-explicit-any
const slots = (f: Files, set: string): { slot: number; command: string }[] => entry(f, 'commandSets', set)['slots'];
/** Takes a button out of the Foundry's own set and out of every set a general swaps in for it (`Set_Foundry_<General>`): a button on any of them is a button. */
const takeFromFoundry = (f: Files, command: string): number => {
  let taken = 0;
  for (const e of f['commandSets']!.entries) {
    if (e['id'] !== 'u2050.Set_Foundry' && !String(e['id']).startsWith('u2050.Set_Foundry_')) continue;
    const set = e['slots'] as { slot: number; command: string }[];
    const i = set.findIndex((x) => x.command === command);
    if (i !== -1) { set.splice(i, 1); taken += 1; }
  }
  return taken;
};

describe('the Field Manual promises (the real rules)', () => {
  const facts = new RulesFacts(toolchain().built.files as unknown as RulesFiles);

  it('a promised action with no button', () => {
    expect(unlisted(buttonFaults(docs, facts, notEncoded()))).toEqual([]);
  });

  it('a counter whose target is immune', () => {
    expect(unlisted(counterFaults(docs, facts))).toEqual([]);
  });

  it('an upgrade that charges twice', () => {
    expect(unlisted(twiceFaults(docs, facts))).toEqual([]);
  });

  it('the allow-list holds only real faults, each with a reason (a stale line fails)', () => {
    expect(judge(allFaults(docs, facts, notEncoded()), known)).toEqual([]);
    for (const k of known) expect(k.reason, `${k.check}:${k.key}`).toMatch(/^(awaiting .*|solar.io chose build, )2026-12-12/);
  });

  it('the owed promises are the lines solar.io chose to build (2026-12-12), each still written in the design document', () => {
    const owed = readOwed(REPO);
    expect(owedProblems(loaded, owed)).toEqual([]);
    expect(owed.length).toBe(6); // Argent pass: the Kite's detector, the Vigil's roof laser and the Mender's riders were delivered by generals C2 (the Vigil's line now says it guards its neighbours, not itself). C2: Brand's area flame and the Pyre's Slag are shipped. Generals: the Comet's "too fast to be hit" line left the design document when its drop cover was built; objectives: the Warden's garrison and capture lines and the Partisan's came true
    for (const o of owed) expect(o.reason, `${o.faction}/${o.unit}`).toMatch(/^solar.io chose build, 2026-12-12; lands in the (Argent|Kiln|Fray|Null Directive) pass \(Phase 2\)$/);
  });

  it('the free Snare Post is never bought: no page lists it, and the list of left-out entries holds only it (the Crucible is Ironclad\'s now)', () => {
    expect(readLeftOut(REPO).map((l) => `${l.faction}/${l.unit}`)).toEqual(['fray/snare-post-free']); // F11: the Ghost Cell's free Snare Post, never bought
    expect(leftOutProblems(loaded, readLeftOut(REPO))).toEqual([]);
  });
});

describe('each check finds a planted fault', () => {
  const found = (f: Files, check: 'button' | 'counter' | 'twice', docsIn = docs): string[] => {
    const facts = new RulesFacts(f as unknown as RulesFiles);
    const all = check === 'button' ? buttonFaults(docsIn, facts, notEncoded()) : check === 'counter' ? counterFaults(docsIn, facts) : twiceFaults(docsIn, facts);
    return unlisted(all);
  };

  it('a building button taken away: the Sabre can no longer be built', () => {
    const f = files();
    expect(takeFromFoundry(f, 'u2050.Cmd_TrainSabre')).toBeGreaterThan(1); // the Foundry's own set and the generals' sets
    expect(found(f, 'button').join('\n')).toContain('argent/sabre:build');
  });

  it('a power button taken away: Blind has no button on the headquarters or the shortcut bar', () => {
    const f = files();
    for (const c of f['commands']!.entries) if (c['specialPower'] === 'u2050.Power_Blind') c['specialPower'] = 'u2050.Power_Hardline';
    expect(found(f, 'button').join('\n')).toContain('argent/power:Blind');
  });

  it('an upgrade button taken away: Tungsten Rounds is bought nowhere', () => {
    const f = files();
    expect(takeFromFoundry(f, 'u2050.Cmd_UpgradeTungstenRounds')).toBeGreaterThan(0);
    expect(found(f, 'button').join('\n')).toContain('argent/upgrade:Tungsten Rounds');
  });

  it('an action line with no mechanism: a unit promises "Sprint: runs..." and no rule delivers it', () => {
    const f = files();
    const planted = { id: 'u2050.Warden', ability: 'Sprint: runs twice as fast for 5 seconds', reason: 'unmapped: no entry in assignments.json abilities' };
    const facts = new RulesFacts(f as unknown as RulesFiles);
    expect(unlisted(buttonFaults(docs, facts, [...notEncoded(), planted])).join('\n')).toContain('argent/warden:Sprint');
  });

  it('a counter that cannot hurt: the Sabre\'s counter is a Warden whose small arms the vehicle armour shrugs off', () => {
    const f = files();
    entry(f, 'armors', 'u2050.Armor_Vehicle')['damagePercent']['smallArms'] = 0;
    const planted = docs.map((d) => (d.faction.slug === 'argent' ? { ...d, units: d.units.map((u) => (u.slug === 'sabre' ? { ...u, counter: 'Wardens' } : u)) } : d));
    expect(found(f, 'counter', planted).join('\n')).toContain('argent/sabre:Counter:Warden');
  });

  it('a strong-against that cannot be hit: the Warden is strong against aircraft its carbine cannot aim at', () => {
    const f = files();
    for (const w of f['weapons']!.entries) if (w['id'] === 'u2050.Weapon_SmartCarbine') w['targets'] = ['ground'];
    const planted = docs.map((d) => (d.faction.slug === 'argent' ? { ...d, units: d.units.map((u) => (u.slug === 'warden' ? { ...u, strong: 'Aircraft' } : u)) } : d));
    expect(found(f, 'counter', planted).join('\n')).toContain('argent/warden:Strong against:aircraft');
  });

  it('an upgrade sold at two buildings: Tungsten Rounds also on the Flight Deck is paid for twice', () => {
    const f = files();
    slots(f, 'u2050.Set_FlightDeck').push({ slot: 12, command: 'u2050.Cmd_UpgradeTungstenRounds' });
    expect(found(f, 'twice').join('\n')).toContain('Tungsten Rounds:sold twice');
  });

  it('two upgrades for one bonus: a second weapon-bonus upgrade on the Sabre', () => {
    const f = files();
    const sabre = entry(f, 'objects', 'u2050.Sabre');
    sabre['components'].push({ key: 'up.A.0', type: 'upgrade.weaponBonus', config: { triggeredBy: ['u2050.Upgrade_SeekerMissiles'] } }, { key: 'up.B.0', type: 'upgrade.weaponBonus', config: { triggeredBy: ['u2050.Upgrade_TungstenRounds'] } });
    expect(found(f, 'twice').join('\n')).toContain('Sabre:Seeker Missiles / Tungsten Rounds:same bonus');
  });

  it('an allow-list line that matches no fault fails, and a fault with no line fails', () => {
    const stale: KnownFault[] = [...known, { check: 'button', key: 'argent/warden:build', reason: 'awaiting solar.io\'s build-or-cut, 2026-12-12' }];
    const facts = new RulesFacts(toolchain().built.files as unknown as RulesFiles);
    const all = allFaults(docs, facts, notEncoded());
    expect(judge(all, stale)).toEqual([`tools/content/help-known-faults.json: "button:argent/warden:build" is listed but no longer a fault: delete the line`]);
    // a fault with no line, and a line with no reason: the list is empty today (generals: the Swarm Expansion button was built), so the fault is planted
    const f = files();
    expect(takeFromFoundry(f, 'u2050.Cmd_TrainSabre')).toBeGreaterThan(1);
    const planted = allFaults(docs, new RulesFacts(f as unknown as RulesFiles), notEncoded());
    expect(judge(planted, known).join('\n')).toContain('help button check');
    expect(judge(planted, [...known, { check: 'button', key: 'argent/sabre:build', reason: '' }]).join('\n')).toContain('has no reason');
  });

  it('an owed promise whose text is gone from the design entry fails, and so does one with no entry, no reason, or listed twice', () => {
    const o = readOwed(REPO)[0]!;
    expect(owedProblems(loaded, [{ ...o, text: 'a line nobody wrote' }]).join('\n')).toContain('is no longer written in the design document');
    expect(owedProblems(loaded, [{ ...o, unit: 'no-such-unit' }]).join('\n')).toContain('names no entry');
    expect(owedProblems(loaded, [{ ...o, reason: ' ' }]).join('\n')).toContain('has no reason');
    expect(owedProblems(loaded, [o, o]).join('\n')).toContain('is listed twice');
  });

  it('a left-out entry the design document no longer has fails, and so does one with no reason', () => {
    const l = readLeftOut(REPO)[0]!;
    expect(leftOutProblems(loaded, [{ ...l, unit: 'no-such-unit' }]).join('\n')).toContain('is no longer in the design document');
    expect(leftOutProblems(loaded, [{ ...l, reason: '' }]).join('\n')).toContain('has no reason');
  });
});
