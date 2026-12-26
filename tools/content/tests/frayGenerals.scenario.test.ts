// Fray's three generals on the real 2050 rules (docs/plans/2050-generals-fray-build.md slice F11): the scenarios packages/sim/scenarios/u2050/generals/{wreckers,wreckers-war-rig,ghost-cell,
// ghost-cell-ghosts,ghost-cell-wreck-wall,standard-fray-no-wreck-wall,sky-rats,fray-wreck-cover}.json run on the committed rules (every bound and recorded hash holds), again on copies of the rules with
// one mechanism taken out (each must fail, and a NAMED check must be the one that does), and with save/load checkpoints taken inside the wreck tow, the cover, the War Rig sweep and the decoys.
// The War Rig and the wreck walls were Fray's Aggressive and Defensive modes before F11 (tools/content/tests/modes.scenario.test.ts kept the Kiln and Null Directive cases); Standard Fray has neither.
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
const SCENARIOS = ['wreckers', 'wreckers-war-rig', 'ghost-cell', 'ghost-cell-ghosts', 'ghost-cell-wreck-wall', 'standard-fray-no-wreck-wall', 'sky-rats', 'fray-wreck-cover'];

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

type Files = { objects: Any[]; upgrades: Any[] };
const KINDS = ['objects', 'upgrades'] as const;

/** A packs directory holding a copy of the 2050 rules after `edit` changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: (f: Files) => number): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-f11-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const docs = Object.fromEntries(KINDS.map((k) => [k, JSON.parse(readFileSync(join(dir, `u2050-rules/rules/${k}.json`), 'utf8')) as { entries: Any[] }]));
  const changed = edit(Object.fromEntries(KINDS.map((k) => [k, docs[k]!.entries])) as unknown as Files);
  for (const k of KINDS) writeFileSync(join(dir, `u2050-rules/rules/${k}.json`), JSON.stringify(docs[k], null, 2));
  return { dir, changed };
}

const obj = (f: Files, id: string): Any => f.objects.find((o) => o.id === id) as Any;
const effects = (f: Files, general: string): Any => (f.upgrades.find((u) => u.id === `u2050.Upgrade_General${general}`) as Any).playerEffects;
/** Removes the components of an object whose key starts with `prefix`; returns how many went. */
const dropKeys = (o: Any, prefix: string): number => { const n = o.components.length; o.components = o.components.filter((c: Any) => !String(c.key).startsWith(prefix)); return n - o.components.length; };
const drop = (o: Any, type: string): number => { const n = o.components.length; o.components = o.components.filter((c: Any) => c.type !== type); return n - o.components.length; };
/** Removes the general's player-effect rows of `field` that `pick` selects; returns how many went. */
const dropEffect = (f: Files, general: string, field: string, pick: (c: Any) => boolean): number => {
  const e = effects(f, general);
  const n = (e[field] as Any[]).length;
  e[field] = (e[field] as Any[]).filter((c) => !pick(c));
  if ((e[field] as Any[]).length === 0) delete e[field];
  return n - (e[field] ?? []).length;
};
/** Removes one named factor from the general's upgrade; returns 1 when it was there. */
const dropFactor = (f: Files, general: string, name: string): number => {
  const e = effects(f, general);
  if (e.factors?.[name] === undefined) return 0;
  delete e.factors[name];
  if (Object.keys(e.factors).length === 0) delete e.factors;
  return 1;
};
const BARS_REJECT = /FAIL event: [0-9]+ commandRejected events where \{"reason":"notInCommandSet","player":1\}, expected 2/;

const MUTATIONS: { scenario: string; id: string; mutation: string; edit: (f: Files) => number; failing: RegExp }[] = [
  // Wreckers
  {
    scenario: S('wreckers'), id: 'u2050.generals.wreckers', mutation: 'the Wreckers Chop Shop keeps the Standard bar (the Ark and the Mire stay, the War Rig is not on it)',
    edit: (f) => dropKeys(obj(f, 'u2050.ChopShop'), 'general.wreckers.'), failing: BARS_REJECT,
  }, {
    scenario: S('wreckers'), id: 'u2050.generals.wreckers', mutation: 'infantry cost what they always did',
    edit: (f) => dropEffect(f, 'Wreckers', 'cost', () => true), failing: /FAIL money: a money 98470 at tick 9, expected 98457/,
  }, {
    scenario: S('wreckers'), id: 'u2050.generals.wreckers', mutation: 'scrap is worth what it always was (no scrap.yield)',
    edit: (f) => dropFactor(f, 'Wreckers', 'scrap.yield'), failing: /FAIL player: a scrap 157 at tick 690, expected 204/,
  }, {
    scenario: S('wreckers'), id: 'u2050.generals.wreckers', mutation: 'kits cost what they always did (no kit.cost)',
    edit: (f) => dropFactor(f, 'Wreckers', 'kit.cost'), failing: /FAIL player: a scrap 124 at tick 800, expected 150/,
  }, {
    scenario: S('wreckers-war-rig'), id: 'u2050.generals.wreckers-war-rig', mutation: 'the War Rig has no scrap sweep, so driving past a wreck collects nothing',
    edit: (f) => drop(obj(f, 'u2050.WarRig'), 'scrapSweep'), failing: /FAIL player: a scrap 0 at tick 899, expected 204/,
  }, {
    scenario: S('wreckers-war-rig'), id: 'u2050.generals.wreckers-war-rig', mutation: 'a kit is fitted anywhere (fit range 100000), so the far Rattler is fitted too',
    edit: (f) => { let n = 0; for (const o of f.objects) for (const c of o.components) if (c.type === 'scrapKits') { c.config['fitRange'] = 100000; n++; } return n; },
    failing: /FAIL event: 0 commandRejected events/,
  },
  // Ghost Cell
  {
    scenario: S('ghost-cell'), id: 'u2050.generals.ghost-cell', mutation: 'the Ghost Cell Chop Shop keeps the Standard bar (the Sling and the Magpie stay)',
    edit: (f) => dropKeys(obj(f, 'u2050.ChopShop'), 'general.ghost-cell.'), failing: BARS_REJECT,
  }, {
    scenario: S('ghost-cell'), id: 'u2050.generals.ghost-cell', mutation: 'Jacks cost what they always did',
    edit: (f) => dropEffect(f, 'GhostCell', 'cost', (c) => c.percent === -33), failing: /FAIL money: a money 99123 at tick 9, expected 99272/,
  }, {
    scenario: S('ghost-cell'), id: 'u2050.generals.ghost-cell', mutation: 'vehicles cost what they always did',
    edit: (f) => dropEffect(f, 'GhostCell', 'cost', (c) => c.percent === -10), failing: /FAIL money: a money 99224 at tick 9, expected 99272/,
  }, {
    scenario: S('ghost-cell'), id: 'u2050.generals.ghost-cell', mutation: 'Jacks build in the time they always did',
    edit: (f) => dropEffect(f, 'GhostCell', 'buildTime', () => true), failing: /FAIL exists: a has 0 u2050\.Jack at tick 200, expected 1/,
  }, {
    scenario: S('ghost-cell'), id: 'u2050.generals.ghost-cell', mutation: 'the Camp brings no free Snare Post (no campSnare)',
    edit: (f) => drop(obj(f, 'u2050.Camp'), 'campSnare'), failing: /FAIL exists: a has 0 u2050\.SnarePostFree at tick 1500, expected 1/,
  }, {
    scenario: S('ghost-cell'), id: 'u2050.generals.ghost-cell', mutation: 'the free Post waits for the Wreckers general, so the Ghost Cell Camp makes none',
    edit: (f) => { let n = 0; for (const c of obj(f, 'u2050.Camp').components) if (c.type === 'campSnare') { c.config['requiresUpgrade'] = 'u2050.Upgrade_GeneralWreckers'; n++; } return n; },
    failing: /FAIL exists: a has 0 u2050\.SnarePostFree at tick 1500, expected 1/,
  }, {
    scenario: S('ghost-cell-ghosts'), id: 'u2050.generals.ghost-cell-ghosts', mutation: 'Ghost Army decoys last what they always did (no decoy.duration)',
    edit: (f) => dropFactor(f, 'GhostCell', 'decoy.duration'), failing: /FAIL templateCount: a has 0 u2050\.Ghost at tick 1400, expected 10\.\.10/,
  }, {
    scenario: S('ghost-cell-wreck-wall'), id: 'u2050.generals.ghost-cell-wreck-wall', mutation: 'the Tinker cannot tow (no wreckTow component), so the wreck stays off the road and the Ram drives through',
    edit: (f) => drop(obj(f, 'u2050.Tinker'), 'wreckTow'), failing: /FAIL (event: [0-9]+ commandRejected|position: ram ends)/,
  }, {
    scenario: S('ghost-cell-wreck-wall'), id: 'u2050.generals.ghost-cell-wreck-wall', mutation: 'the Tinker tows only for the Wreckers general, so under the Ghost Cell its tow is refused',
    edit: (f) => { let n = 0; for (const c of obj(f, 'u2050.Tinker').components) if (c.type === 'wreckTow') { c.config['requiresUpgrade'] = 'u2050.Upgrade_GeneralWreckers'; n++; } return n; },
    failing: /FAIL (event: [0-9]+ commandRejected|position: ram ends)/,
  }, {
    scenario: S('standard-fray-no-wreck-wall'), id: 'u2050.generals.standard-fray-no-wreck-wall', mutation: 'the Tinker tows for every player (no gate on the wreckTow component), so Standard Fray has wreck walls',
    edit: (f) => { let n = 0; for (const c of obj(f, 'u2050.Tinker').components) if (c.type === 'wreckTow') { delete c.config['requiresUpgrade']; n++; } return n; },
    failing: /FAIL event: 0 commandRejected events where \{"player":1\}, expected 1/,
  },
  // Sky Rats
  {
    scenario: S('sky-rats'), id: 'u2050.generals.sky-rats', mutation: 'the Sky Rats Chop Shop keeps the Standard bar (the Rattler and the Trojan stay)',
    edit: (f) => dropKeys(obj(f, 'u2050.ChopShop'), 'general.sky-rats.'), failing: BARS_REJECT,
  }, {
    scenario: S('sky-rats'), id: 'u2050.generals.sky-rats', mutation: 'aircraft cost what they always did',
    edit: (f) => dropEffect(f, 'SkyRats', 'cost', () => true), failing: /FAIL money: a money 98185 at tick 9, expected 98225/,
  },
  // the wreck cover, for every faction
  {
    scenario: S('fray-wreck-cover'), id: 'u2050.generals.fray-wreck-cover', mutation: 'no infantry takes cover (no wreckCover component on any of them)',
    edit: (f) => f.objects.reduce((n, o) => n + drop(o, 'wreckCover'), 0), failing: /FAIL health: tCover health 51\.2/,
  }, {
    scenario: S('fray-wreck-cover'), id: 'u2050.generals.fray-wreck-cover', mutation: 'cover reaches 80 from the wreck (a Tinker 47.8 from the edge is covered too)',
    edit: (f) => { let n = 0; for (const o of f.objects) for (const c of o.components) if (c.type === 'wreckCover') { c.config['radius'] = 80; n++; } return n; },
    failing: /FAIL health: tEdge health 62\.72/,
  },
];

describe('Fray\'s three generals on the real 2050 rules', () => {
  it('pass on the committed rules: every bound and every recorded hash', () => {
    const r = cli([...SCENARIOS.map(S), '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain(`${SCENARIOS.length} passed, 0 failed, 0 skipped`);
    // the numbers the bounds pin
    expect(r.out).toMatch(/money: a money 98457 at tick 9/); // Wreckers: War Rig 1400 and Partisan 143 (130 plus 10 percent)
    expect(r.out).toMatch(/money: c money 98495 at tick 9/); // Standard: Ark 850, Mire 525, Partisan 130
    expect(r.out).toMatch(/player: a scrap 204 at tick 690/); // Wreckers: 157 scrap at 1.3
    expect(r.out).toMatch(/player: c scrap 157 at tick 690/);
    expect(r.out).toMatch(/player: a scrap 150 at tick 800/); // the Weld Rig for 54 of 80
    expect(r.out).toMatch(/money: a money 99272 at tick 9/); // Ghost Cell: Rattler 427 (475 less 10 percent) and Jack 301
    expect(r.out).toMatch(/money: c money 97145 at tick 9/); // Standard: Sling 1050, Magpie 880, Rattler 475, Jack 450
    expect(r.out).toMatch(/money: a money 98225 at tick 9/); // Sky Rats: Bandit 880, Magpie 405, Partisan 130, Gnat 360 (400 less 10 percent)
    expect(r.out).toMatch(/money: c money 97255 at tick 9/); // Standard: Rattler 475, Trojan 855, Magpie 880, Bandit 405, Partisan 130
    expect(r.out).toMatch(/templateCount: a has 10 u2050\.Ghost at tick 2600/); // 90 seconds
    expect(r.out).toMatch(/templateCount: c has 0 u2050\.Ghost at tick 1400/); // 45 seconds
    expect(r.out).toMatch(/position: ram ends [0-9.]+ from \(1305, 505\)/); // Standard Fray: no wall, the Ram drives through
    expect(r.out).toMatch(/health: tCover health 62\.72/);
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

  it('checkpoints taken while the wreck is hitched (ticks 150, 300, 450), inside the cover, the War Rig sweep and the decoys restore and replay to the same hash', () => {
    const r = cli([S('ghost-cell-wreck-wall'), S('fray-wreck-cover'), S('wreckers-war-rig'), S('ghost-cell-ghosts'), '--packs', PACKS, '--checkpoint-at', '45,150,300,450', '--checkpoint-continue', '300']);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    expect(r.out).toContain('checkpoint conformance: 4 of 4 scenarios pass, 0 fail');
  }, 600_000);
});
