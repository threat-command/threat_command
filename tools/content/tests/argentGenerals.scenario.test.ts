// Argent's three generals on the real 2050 rules (docs/plans/2050-generals-build.md slice S4): the scenarios packages/sim/scenarios/u2050/generals/{skyward,skyward-rearm,hardlight,hardlight-pylon,
// netrunner,netrunner-mesh,netrunner-forward-relay,standard-argent,capture-skyward-foundry,capture-standard-flight-deck}.json run on the committed rules (every bound and recorded hash holds), again
// on copies of the rules with one mechanism taken out (each must fail, and a NAMED check must be the one that does), and with save/load checkpoints taken inside the capture and the point defence.
// Every expected number is written out in the scenario files and here.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

type Any = Record<string, any>;
const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/generals');
const PACKS = join(REPO, 'content/packs');
const S = (name: string): string => join(DIR, `${name}.json`);
const SCENARIOS = ['skyward', 'skyward-rearm', 'hardlight', 'hardlight-pylon', 'netrunner', 'netrunner-mesh', 'netrunner-forward-relay', 'standard-argent', 'capture-skyward-foundry', 'capture-standard-flight-deck'];

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Files = { objects: Any[]; upgrades: Any[]; commandSets: Any[]; factions: Any[] };
const KINDS = ['objects', 'upgrades', 'commandSets', 'factions'] as const;

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (f: Files) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-s4-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const docs = Object.fromEntries(KINDS.map((k) => [k, JSON.parse(readFileSync(join(dir, `u2050-rules/rules/${k}.json`), 'utf8')) as { entries: Any[] }]));
  const changed = edit(Object.fromEntries(KINDS.map((k) => [k, docs[k]!.entries])) as unknown as Files);
  for (const k of KINDS) writeFileSync(join(dir, `u2050-rules/rules/${k}.json`), JSON.stringify(docs[k], null, 2));
  return { dir, changed };
}

const obj = (f: Files, id: string): Any => f.objects.find((o) => o.id === id) as Any;
const upgrade = (f: Files, id: string): Any => f.upgrades.find((u) => u.id === id) as Any;
const GEN = (k: string): string => `u2050.Upgrade_General${k}`;
/** Removes the components of an object whose key starts with `prefix`; returns how many went. */
const dropKeys = (o: Any, prefix: string): number => { const n = o.components.length; o.components = o.components.filter((c: Any) => !String(c.key).startsWith(prefix)); return n - o.components.length; };
const drop = (o: Any, type: string): number => { const n = o.components.length; o.components = o.components.filter((c: Any) => c.type !== type); return n - o.components.length; };
const playerEffect = (f: Files, general: string, field: string, pick: (c: Any) => boolean): number => {
  const e = upgrade(f, GEN(general)).playerEffects;
  const n = (e[field] as Any[]).length;
  e[field] = (e[field] as Any[]).filter((c) => !pick(c));
  if ((e[field] as Any[]).length === 0) delete e[field];
  return n - (e[field] ?? []).length;
};

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (f: Files) => number; failing: RegExp }[] = [
  // Skyward
  {
    scenario: S('skyward'), id: 'u2050.generals.skyward', mutation: 'the Skyward bars are not swapped (the Foundry and the Flight Deck keep the Standard bars)',
    edit: (f) => dropKeys(obj(f, 'u2050.Foundry'), 'general.skyward.') + dropKeys(obj(f, 'u2050.FlightDeck'), 'general.skyward.'),
    failing: /FAIL event: [0-9]+ commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 2/,
  }, {
    scenario: S('skyward'), id: 'u2050.generals.skyward', mutation: 'aircraft get no extra health from the general',
    edit: (f) => f.objects.reduce((n, o) => n + dropKeys(o, 'general.skyward.health'), 0),
    failing: /FAIL health: shrikeA health 275, expected 315\.5\.\.316\.5/,
  }, {
    scenario: S('skyward'), id: 'u2050.generals.skyward', mutation: 'ground vehicles cost what they always did',
    edit: (f) => { const e = upgrade(f, GEN('Skyward')).playerEffects; const n = e.cost.length; delete e.cost; return n; },
    failing: /FAIL money: a money 98300 at tick 600, expected 98194\.5\.\.98195\.5/,
  }, {
    scenario: S('skyward-rearm'), id: 'u2050.generals.skyward-rearm', mutation: 'the Skyward rearm factor is gone, so its Talon reloads in the 90 ticks of a Standard one',
    edit: (f) => { const e = upgrade(f, GEN('Skyward')).playerEffects; const n = Object.keys(e.factors).length; delete e.factors; return n; },
    failing: /FAIL event: 0 tookOff events where \{"aircraft":"talonA"\} in ticks 331\.\.351, expected 1/,
  },
  // Hardlight
  {
    scenario: S('hardlight-pylon'), id: 'u2050.generals.hardlight-pylon', mutation: 'the Relay Pylon has no weapon-set upgrade, so the Hardlight grant gives it no arc gun',
    edit: (f) => drop(obj(f, 'u2050.RelayPylon'), 'upgrade.weaponSet'),
    failing: /FAIL alive: levyA alive, expected dead/,
  }, {
    scenario: S('hardlight-pylon'), id: 'u2050.generals.hardlight-pylon', mutation: 'the arc gun waits for the Netrunner general instead (no pylon here has it)',
    edit: (f) => { let n = 0; for (const c of obj(f, 'u2050.RelayPylon').components) if (c.type === 'upgrade.weaponSet') { c.config.triggeredBy = [GEN('Netrunner')]; n++; } return n; },
    failing: /FAIL alive: levyA alive, expected dead/,
  }, {
    scenario: S('hardlight'), id: 'u2050.generals.hardlight', mutation: 'the Hardlight Flight Deck keeps the Standard bar, so the Comet and the Shade are still on it',
    edit: (f) => dropKeys(obj(f, 'u2050.FlightDeck'), 'general.hardlight.'),
    failing: /FAIL event: [0-9]+ commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 2/,
  }, {
    scenario: S('hardlight'), id: 'u2050.generals.hardlight', mutation: 'aircraft cost what they always did',
    edit: (f) => playerEffect(f, 'Hardlight', 'cost', (c) => c.percent === 15),
    failing: /FAIL money: a money 97845 at tick 600/,
  }, {
    scenario: S('hardlight'), id: 'u2050.generals.hardlight', mutation: 'defences cost what they always did',
    edit: (f) => playerEffect(f, 'Hardlight', 'cost', (c) => c.percent === -20),
    failing: /FAIL money: a money 97434 at tick 600/,
  }, {
    scenario: S('hardlight'), id: 'u2050.generals.hardlight', mutation: 'defences build in the time they always did',
    edit: (f) => playerEffect(f, 'Hardlight', 'buildTime', () => true),
    failing: /FAIL templateCount: a has 0 complete u2050\.Interceptor at tick 460/,
  },
  // Netrunner
  {
    scenario: S('netrunner'), id: 'u2050.generals.netrunner', mutation: 'the Netrunner Foundry keeps the Standard bar, so there is no Forward Relay button',
    edit: (f) => dropKeys(obj(f, 'u2050.Foundry'), 'general.netrunner.'),
    failing: /FAIL exists: a has 0 u2050\.ForwardRelay at tick 900, expected 1/,
  }, {
    scenario: S('netrunner'), id: 'u2050.generals.netrunner', mutation: 'the Hush and the Cipher cost what they always did',
    edit: (f) => playerEffect(f, 'Netrunner', 'cost', () => true),
    failing: /FAIL money: a money 97800 at tick 900/,
  }, {
    scenario: S('netrunner-mesh'), id: 'u2050.generals.netrunner-mesh', mutation: 'the Mesh does not reach further (mesh.reach gone): the pylon 450 from the Hub never joins',
    edit: (f) => { const e = upgrade(f, GEN('Netrunner')).playerEffects.factors; const n = e['mesh.reach'] === undefined ? 0 : 1; delete e['mesh.reach']; return n; },
    failing: /FAIL position: sabreA ends [0-9.]+ from \(1330, 500\)/,
  }, {
    scenario: S('netrunner-mesh'), id: 'u2050.generals.netrunner-mesh', mutation: 'the Mesh gives no more than a Standard one (mesh.bonus gone): the Depot is out of the Sabre\'s range',
    edit: (f) => { const e = upgrade(f, GEN('Netrunner')).playerEffects.factors; const n = e['mesh.bonus'] === undefined ? 0 : 1; delete e['mesh.bonus']; return n; },
    failing: /FAIL position: sabreA ends [0-9.]+ from \(1330, 500\)/,
  }, {
    scenario: S('netrunner-forward-relay'), id: 'u2050.generals.netrunner-forward-relay', mutation: 'the Forward Relay anchors on the Command Hub like every other node, so 1500 from the Hub it joins nothing',
    edit: (f) => { let n = 0; for (const c of obj(f, 'u2050.ForwardRelay').components) if (c.type === 'aura') { c.config.anchor = 'u2050.CommandHub'; n++; } return n; },
    failing: /FAIL position: sabre1 ends [0-9.]+ from \(2160, 500\)/,
  }, {
    scenario: S('netrunner-forward-relay'), id: 'u2050.generals.netrunner-forward-relay', mutation: 'the Forward Relay has no point-defence laser, so the Longbow missiles land on it',
    edit: (f) => drop(obj(f, 'u2050.ForwardRelay'), 'pointDefenseLaser'),
    failing: /FAIL event: 0 weaponFired events where \{"source":"relayM"\}, expected 2\.\.\*/,
  }, {
    scenario: S('netrunner-forward-relay'), id: 'u2050.generals.netrunner-forward-relay', mutation: 'the Forward Relay has no weapon set, so no arc gun',
    edit: (f) => { const r = obj(f, 'u2050.ForwardRelay'); const n = r.weaponSets?.length ?? 0; r.weaponSets = []; return n; },
    failing: /FAIL alive: levy alive, expected dead/,
  },
  // Standard
  {
    scenario: S('standard-argent'), id: 'u2050.generals.standard-argent', mutation: 'the Standard Foundry bar has lost the Vigil',
    edit: (f) => { const set = f.commandSets.find((s) => s.id === 'u2050.Set_Foundry') as Any; const n = set.slots.length; set.slots = set.slots.filter((s: Any) => s.command !== 'u2050.Cmd_TrainVigil'); return n - set.slots.length; },
    failing: /FAIL exists: a has 0 u2050\.Vigil at tick 1500, expected 1/,
  }, {
    scenario: S('standard-argent'), id: 'u2050.generals.standard-argent', mutation: 'the Standard Foundry bar lists the Forward Relay (only the prerequisite stands in the way)',
    edit: (f) => { const set = f.commandSets.find((s) => s.id === 'u2050.Set_Foundry') as Any; const last = Math.max(...set.slots.map((s: Any) => s.slot)); set.slots.push({ slot: last + 1, command: 'u2050.Cmd_TrainForwardRelay' }); return 1; },
    failing: /FAIL event: 3 commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 4/,
  },
  // Capture
  {
    scenario: S('capture-skyward-foundry'), id: 'u2050.generals.capture-skyward-foundry', mutation: 'no faction lists the general, so a captured structure keeps the previous owner\'s bar (the sim gate is shut)',
    edit: (f) => f.factions.reduce((n, x) => n + (x.generals === undefined ? 0 : (delete x.generals, 1)), 0),
    failing: /FAIL event: 1 commandRejected events, expected 0/,
  }, {
    scenario: S('capture-standard-flight-deck'), id: 'u2050.generals.capture-standard-flight-deck', mutation: 'no faction lists the general, so a captured Flight Deck keeps its Standard bar and has no Talon button',
    edit: (f) => f.factions.reduce((n, x) => n + (x.generals === undefined ? 0 : (delete x.generals, 1)), 0),
    failing: /FAIL event: 1 commandRejected events, expected 0/,
  },
];

describe('Argent\'s three generals on the real 2050 rules', () => {
  it('pass on the committed rules: every bound and every recorded hash', () => {
    const r = cli([...SCENARIOS.map(S), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain(`${SCENARIOS.length} passed, 0 failed, 0 skipped`);
    // the numbers the bounds pin
    expect(r.out).toMatch(/health: shrikeA health 316/); // 275 plus 15 percent
    expect(r.out).toMatch(/health: shrikeC health 275/);
    expect(r.out).toMatch(/money: a money 98195 at tick 600/); // Skyward: Talon 650 and Sabre 1155
    expect(r.out).toMatch(/money: c money 98950 at tick 600/); // Standard Sabre 1050
    expect(r.out).toMatch(/money: a money 97654 at tick 600/); // Hardlight: Shrike 1466 and Interceptor 880
    expect(r.out).toMatch(/money: c money 97625 at tick 600/); // Standard: Shrike 1275 and Interceptor 1100
    expect(r.out).toMatch(/money: a money 98050 at tick 900/); // Netrunner: Forward Relay 1200, Hush 525, Cipher 225
    expect(r.out).toMatch(/money: a money 91935 at tick 1500/); // Standard: every removed unit, the Hush and the Cipher at full price
  }, 600_000);

  for (const m of MUTATIONS) {
    it(`fails when ${m.mutation}, on the named check`, () => {
      const { dir, changed } = mutated(m.edit);
      expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
      const r = cli([m.scenario, '--packs', dir]);
      expect(r.code).toBe(1);
      expect(r.out).toContain(`FAIL  ${m.id}`);
      expect(r.out).toMatch(m.failing);
    }, 120_000);
  }

  it('checkpoints taken inside the capture (ticks 150, 300) and the Forward Relay\'s point defence restore and replay to the same hash', () => {
    const r = cli([S('capture-skyward-foundry'), S('netrunner-forward-relay'), S('skyward-rearm'), '--packs', PACKS, '--checkpoint-at', '150,300', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 3 of 3 scenarios pass, 0 fail');
  }, 600_000);
});
