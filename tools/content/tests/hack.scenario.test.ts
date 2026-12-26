// Hacking from the main building on the real 2050 rules (Null Directive pilot P4, docs/components/hack-power.md): the scenarios of packages/sim/scenarios/u2050/hack run on the committed rules
// (every bound and recorded hash holds), and each one runs again on a copy of the rules with its mechanism taken out of the DATA (it must fail, and a NAMED check must be the one that does).
// The mutations that live in code, not data, are listed at the bottom with the check each one breaks (run by hand when the code is changed: `docs/components/hack-power.md` "Mutations").
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

const CLI = join(REPO, 'packages/sim/cli/scenario.ts');
const DIR = join(REPO, 'packages/sim/scenarios/u2050/hack');
const PACKS = join(REPO, 'content/packs');

function cli(args: string[]): { code: number | null; out: string; err: string } {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: REPO, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '1', GEN_PACKS: join(tmpdir(), 'gen-no-such-packs') } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

interface Component { type: string; config: Record<string, unknown> }
interface Entry { id: string; kinds: string[]; components: Component[] }
interface Power { id: string; reloadMs: number }
interface Command { id: string; options: string[] }
interface CommandSet { id: string; slots: { slot: number; command: string }[] }
type Edit = (objects: { entries: Entry[] }, powers: { entries: Power[] }, rest: { commands: { entries: Command[] }; commandSets: { entries: CommandSet[] } }) => number;

/** A packs directory holding a copy of the 2050 rules after `edit` has changed them; `edit` returns how many things it changed (a mutation that changes nothing proves nothing). */
function mutated(edit: Edit): { dir: string; changed: number } {
  const dir = mkdtempSync(join(tmpdir(), 'gen-u2050-hack-'));
  cpSync(join(PACKS, 'u2050-rules'), join(dir, 'u2050-rules'), { recursive: true });
  const file = (n: string): string => join(dir, `u2050-rules/rules/${n}.json`);
  const objects = JSON.parse(readFileSync(file('objects'), 'utf8')) as { entries: Entry[] };
  const powers = JSON.parse(readFileSync(file('specialPowers'), 'utf8')) as { entries: Power[] };
  const commands = JSON.parse(readFileSync(file('commands'), 'utf8')) as { entries: Command[] };
  const commandSets = JSON.parse(readFileSync(file('commandSets'), 'utf8')) as { entries: CommandSet[] };
  const changed = edit(objects, powers, { commands, commandSets });
  writeFileSync(file('objects'), JSON.stringify(objects, null, 2));
  writeFileSync(file('specialPowers'), JSON.stringify(powers, null, 2));
  writeFileSync(file('commands'), JSON.stringify(commands, null, 2));
  writeFileSync(file('commandSets'), JSON.stringify(commandSets, null, 2));
  return { dir, changed };
}

/** The Mesh Hack button stops needing the uplink (the bar no longer refuses it with `prerequisites`). */
const noUplinkButton: Edit = (_o, _p, { commands }) => {
  let n = 0;
  for (const c of commands.entries) if (c.id === 'u2050.Cmd_PowerMeshHack') { c.options = c.options.filter((x) => x !== 'needUpgrade'); n++; }
  return n;
};
/** The Mesh Hack module is not locked (no `requiresUpgrade`). */
const noUplinkLock: Edit = (objects) => {
  let n = 0;
  for (const o of objects.entries) for (const c of o.components) if (c.type === 'power.hackPower' && c.config['requiresUpgrade'] === 'u2050.Upgrade_MeshUplink') { c.config['requiresUpgrade'] = null; n++; }
  return n;
};
/** A command is taken out of a structure's command set (the button is gone from that building's bar). */
const withoutButton = (set: string, command: string): Edit => (_o, _p, { commandSets }) => {
  let n = 0;
  for (const s of commandSets.entries) if (s.id === set) { const before = s.slots.length; s.slots = s.slots.filter((x) => x.command !== command); n += before - s.slots.length; }
  return n;
};

/** The headquarters loses its one-button Firewall swap (`upgrade.commandSet`): step II is then in no bar, so it can never be bought. */
const withoutFirewallSwap = (id: string) => (objects: { entries: Entry[] }): number => {
  let n = 0;
  for (const o of objects.entries) if (o.id === id) { const before = o.components.length; o.components = o.components.filter((c) => c.key !== 'firewall.commandSet'); n += before - o.components.length; }
  return n;
};

/** Sets one field of a headquarters' hack module (the attacker's Command Hub by default; the firewall is read from the TARGET's own module, the Kiln Command Bunker). */
const hackSetting = (field: string, value: unknown, id = 'u2050.CommandHub') => (objects: { entries: Entry[] }): number => {
  let n = 0;
  for (const o of objects.entries) if (o.id === id) for (const c of o.components) if (c.type === 'power.hackPower') { c.config[field] = value; n++; }
  return n;
};
/** Sets one field of the Command Hub's hacker container. */
const bayEdit = (field: string, value: unknown) => (objects: { entries: Entry[] }, _powers?: unknown): number => {
  let n = 0;
  for (const o of objects.entries) if (o.id === 'u2050.CommandHub') for (const c of o.components) if (c.type === 'container.hackers') { c.config[field] = value; n++; }
  return n;
};
/** Empties one category of the hack module (the objects of that category are then not found by kind or component). */
const emptyCategory = (id: string) => (objects: { entries: Entry[] }): number => {
  let n = 0;
  for (const o of objects.entries) if (o.id === 'u2050.CommandHub') {
    for (const c of o.components) if (c.type === 'power.hackPower') for (const cat of c.config['categories'] as { id: string; anyKind: string[]; anyComponent: string[] }[]) if (cat.id === id) { cat.anyKind = []; cat.anyComponent = []; n++; }
  }
  return n;
};

const SCENARIOS: Record<string, { mutation: string; edit: Edit; failing: RegExp }[]> = {
  'unlock-gate.json': [{
    mutation: 'the Mesh Hack button needs no upgrade (the module stays locked: the refusal is not `prerequisites`)',
    edit: noUplinkButton,
    failing: /FAIL event: 0 commandRejected events where \{"reason":"prerequisites"\}, expected 2/,
  }, {
    // ungated, the power is on its ordinary start-up cooldown (ready at 5400), so the launch at 300 is refused notReady instead: the `prerequisites` check names the difference
    mutation: 'the Mesh Hack is not gated at all (no button option, no lock)',
    edit: (o, p, r) => noUplinkButton(o, p, r) + noUplinkLock(o, p, r),
    failing: /FAIL event: 0 commandRejected events where \{"reason":"prerequisites"\} in ticks 300\.\.300, expected 1/,
  }, {
    // each gate alone is an equivalent mutant (the other still refuses with `prerequisites`): the module's lock is proved by the one above, the button's by the first
    mutation: 'the unlock starts the cooldown instead of making the power ready (readyOnUnlock false)',
    edit: (objects) => {
      let n = 0;
      for (const o of objects.entries) for (const c of o.components) if (c.type === 'power.hackPower' && c.config['requiresUpgrade'] === 'u2050.Upgrade_MeshUplink') { c.config['readyOnUnlock'] = false; n++; }
      return n;
    },
    failing: /FAIL power: a's u2050\.Power_MeshHack ready \(rising edge\) at tick \d+, expected 1209/,
  }],
  'firewall-purchase.json': [{
    mutation: 'the Command Bunker has no Firewall swap, so Air Gap II is never on its bar after Air Gap I',
    edit: withoutFirewallSwap('u2050.CommandBunker'),
    failing: /FAIL upgrade: b lacks u2050\.Upgrade_AirGapII at tick 1909, expected owned/,
  }, {
    mutation: 'a firewall level shortens a hack by 10 percent instead of 25',
    edit: hackSetting('firewallPercentPerLevel', 10, 'u2050.CommandBunker'),
    failing: /FAIL event: 0 hackIncoming events where \{"durationTicks":75,"by":3,"target":2\} in ticks 2000\.\.2000, expected 1/,
  }],
  'hq-purchases.json': [{
    mutation: "the Hideout has no Firewall swap, so Scrambler II is never on its bar",
    edit: withoutFirewallSwap('u2050.Hideout'),
    failing: /FAIL upgrade: c lacks u2050\.Upgrade_ScramblerII at tick 2800, expected owned/,
  }, {
    mutation: "the Command Hub's bar lost the Mesh Uplink",
    edit: withoutButton('u2050.Set_CommandHub', 'u2050.Cmd_UpgradeMeshUplink'),
    failing: /FAIL upgrade: a lacks u2050\.Upgrade_MeshUplink at tick 2800, expected owned/,
  }],
  'power-outage-5s.json': [{
    mutation: 'a hacker adds 2 seconds instead of 1',
    edit: hackSetting('secondsPerHacker', 2),
    failing: /FAIL object: f1 disabled 1 at tick 450, expected false/,
  }, {
    mutation: 'the power category finds no building (its kinds are taken out)',
    edit: emptyCategory('power'),
    failing: /FAIL object: f1 disabled 0 at tick 300, expected true/,
  }],
  'power-outage-cap-15s.json': [{
    // each cap alone is an equivalent mutant (the Hub holds 15 and the module caps at 15): both must go to remove the cap
    mutation: 'there is no cap (the module caps at 30 seconds and the Hub holds 20)',
    edit: (o, p) => hackSetting('maxSeconds', 30)(o, p) + bayEdit('containMax', 20)(o, p),
    failing: /FAIL object: f1 disabled 1 at tick 750, expected false/,
  }, {
    mutation: 'the Hub holds 20 hackers instead of 15',
    edit: bayEdit('containMax', 20),
    failing: /FAIL event: 20 contained events where \{"container":1\}, expected 15/,
  }],
  'firewall-1.json': [{
    mutation: 'a firewall level shortens a hack by 0 percent',
    edit: hackSetting('firewallPercentPerLevel', 0, 'u2050.CommandBunker'),
    failing: /FAIL object: f1 disabled 1 at tick 412, expected false/,
  }],
  'firewall-2.json': [{
    mutation: 'a firewall level shortens a hack by 10 percent instead of 25',
    edit: hackSetting('firewallPercentPerLevel', 10, 'u2050.CommandBunker'),
    failing: /FAIL object: f1 disabled 1 at tick 375, expected false/,
  }],
  'null-directive-firewall.json': [{
    mutation: "Null Directive's Firewall shortens a hack by 0 percent",
    edit: hackSetting('firewallPercentPerLevel', 0, 'u2050.Core'),
    failing: /FAIL object: f1 disabled 1 at tick 412, expected false/,
  }],
  'null-directive.json': [{
    mutation: "the Core holds no Mites (the hacker bay's kind filter is empty)",
    edit: (objects) => {
      let n = 0;
      for (const o of objects.entries) if (o.id === 'u2050.Core') for (const c of o.components) if (c.type === 'container.hackers') { c.config['allowInsideKindOf'] = []; n++; }
      return n;
    },
    failing: /FAIL event: 0 hackIncoming events where \{"category":"power","durationTicks":150,"target":2,"by":1\}, expected 1/,
  }],
  'cash-10.json': [{
    mutation: 'the cash share is 3 percent a second instead of 1.5',
    edit: hackSetting('cashBasisPointsPerSecond', 300),
    failing: /FAIL money: b money 7000 at tick 305, expected 8500/,
  }],
  'cooldown.json': [{
    mutation: 'the power has no reload (it is ready again at once)',
    edit: (_o, powers) => {
      let n = 0;
      for (const p of powers.entries) if (p.id === 'u2050.Power_MeshHack') { p.reloadMs = 0; n++; }
      return n;
    },
    failing: /FAIL power: a's u2050\.Power_MeshHack ready at tick 301, expected not ready/,
  }],
  'category-radar.json': [{
    mutation: 'a disabled radar facility still counts for its owner (offWhileDisabled off)',
    edit: (objects) => {
      let n = 0;
      for (const o of objects.entries) for (const c of o.components) if (c.type === 'upgrade.radar' && c.config['offWhileDisabled'] === true) { c.config['offWhileDisabled'] = false; n++; }
      return n;
    },
    failing: /FAIL player: b radar 1 at tick 310, expected false/,
  }],
};
const FILES = readdirSync(DIR).filter((f) => f.endsWith('.json')).sort();

describe('hacking from the main building on the real 2050 rules', () => {
  it('are the scenarios this file knows (a runner that finds none would pass vacuously)', () => {
    expect(FILES).toEqual([
      'cash-10.json', 'cash-15-rounding.json', 'category-defences.json', 'category-production.json', 'category-radar.json', 'category-supply.json', 'cooldown.json', 'firewall-1.json',
      'firewall-2-alone.json', 'firewall-2.json', 'firewall-purchase.json', 'hackers-immune.json', 'hq-purchases.json', 'null-directive-firewall.json', 'null-directive.json', 'power-outage-5s.json',
      'power-outage-cap-15s.json', 'unlock-gate.json',
    ]);
  });

  it('pass on the committed rules, every bound and every recorded hash', () => {
    const r = cli([DIR, '--packs', PACKS]);
    expect(r.err).toBe('');
    expect(r.code).toBe(0);
    for (const f of FILES) expect(r.out, f).toContain(`PASS  u2050.hack.${f.replace('.json', '')}`);
    expect(r.out).toContain(`${FILES.length} passed, 0 failed, 0 skipped`);
    expect(r.out.match(/recorded hashes match \(every 30 ticks\)/g)?.length).toBe(FILES.length);
    // the numbers the acceptance list pins
    expect(r.out).toMatch(/object: f1 disabled 1 at tick 449, expected true/);
    expect(r.out).toMatch(/object: f1 disabled 0 at tick 450, expected false/);
    expect(r.out).toMatch(/object: f1 disabled 1 at tick 749, expected true/);
    expect(r.out).toMatch(/object: f1 disabled 1 at tick 411, expected true/);
    expect(r.out).toMatch(/money: b money 8500 at tick 305/);
    expect(r.out).toMatch(/event: 1 hackEnded events where .* in ticks 450\.\.450, expected 1/);
  }, 300_000);

  for (const [file, mutations] of Object.entries(SCENARIOS)) {
    for (const m of mutations) {
      it(`${file} fails when ${m.mutation}, on the named check`, () => {
        const { dir, changed } = mutated(m.edit);
        expect(changed, 'the mutation changed nothing: it would prove nothing').toBeGreaterThan(0);
        const r = cli([join(DIR, file), '--packs', dir]);
        expect(r.code).toBe(1);
        expect(r.out).toContain(`FAIL  u2050.hack.${file.replace('.json', '')}`);
        expect(r.out).toMatch(m.failing);
      }, 120_000);
    }
  }
});

// Code mutations (run by hand, see docs/components/hack-power.md):
//   hackers-immune.json    packages/sim/src/core/world.ts  `kill` without the ridersImmune guard         -> FAIL object: h1 health unavailable at tick 310 (a hacker inside died)
//   hackers-immune.json    packages/sim/src/contain/hackers.ts  `processDamageToContained` not overridden (damagePercentToUnits 100 in the data) -> FAIL object: h1 health ... at tick 460
//   firewall-2-alone.json  packages/sim/src/hack/index.ts  `firewallLevel` counting every held upgrade, not the prefix -> FAIL object: f1 disabled 0 at tick 449, expected true
//   power-outage-5s.json   packages/sim/src/combat/runtime.ts  `rt.hacks.step` not called -> FAIL event: 0 hackEnded events ... in ticks 450..450, expected 1
//   power-outage-5s.json   combat/hackLedger.ts `persistTransient(HackLedger, ['pending'])`, run with --checkpoint-at 349 -> FAIL checkpoint: the hash differs at: service combat
//   unlock-gate.json       packages/sim/src/power/kernel.ts  `unlock` never clearing `locked` -> FAIL power: a's u2050.Power_MeshHack ready (rising edge) at tick never, expected 1209
