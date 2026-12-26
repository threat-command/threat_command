// The roster in the sim worker (Milestone 6 phase 0 step 5): the setup message carries the roster, the host compiles it into the content, and the control bar's
// answer for a selection comes back with the out-of-roster button hidden (the reason `notInRoster`). Snapshots are encoded for the local player (viewer 1).
import { existsSync, readFileSync } from 'node:fs';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { describe, expect, it } from 'vitest';
import { baseParts, baseRuleset } from '../../../packages/sim/tests/fixtures/baseEngine';
import { miniParts, miniRuleset } from '../../../packages/sim/tests/fixtures/miniEngine';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import type { FromSim, ToSim } from '../src/sim/protocol';
import { chooseRoster } from '../src/roster';
import { SimHost } from '../src/sim/simHost';

function wire() {
  let client!: SimClient;
  const host: SimHost = new SimHost({ fixture: { ruleset: miniRuleset, parts: miniParts }, fixtures: { base: { ruleset: baseRuleset, parts: baseParts } }, now: () => 0 }, (m: FromSim, transfer) => {
    client.onMessage(structuredClone(m, transfer ? { transfer } : undefined) as FromSim);
  });
  const worker: WorkerLike = { postMessage: (m: ToSim) => host.handle(structuredClone(m)), addEventListener: () => undefined, terminate: () => undefined };
  client = new SimClient(worker, () => 0);
  return { host, client };
}
const SPAWN = [{ template: 'fx.CommandCenter', owner: 1, x: 300, y: 300, yawDeg: 0 }];

describe('the roster in the setup message', () => {
  it('without one every button of the command center is offered; with one the outside unit and upgrade are hidden notInRoster', async () => {
    const open = wire();
    await open.client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: SPAWN });
    open.client.select([open.host.currentWorld!.objects()[0]!.id]);
    expect(open.client.ui!.buttons.find((b) => b.command === 'fx.CmdBuildDozer')).toMatchObject({ state: 'cantAfford', reason: 'cannotAfford' }); // offered; the world has no money

    const limited = wire();
    await limited.client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: SPAWN, roster: { objects: ['fx.CommandCenter'], upgrades: ['fx.UpgradeSupplyLines'] } });
    limited.client.select([limited.host.currentWorld!.objects()[0]!.id]);
    const buttons = limited.client.ui!.buttons;
    expect(buttons.find((b) => b.command === 'fx.CmdBuildDozer')).toMatchObject({ state: 'hidden', reason: 'notInRoster' });
    expect(buttons.find((b) => b.command === 'fx.CmdUpgradeRadar')).toMatchObject({ state: 'hidden', reason: 'notInRoster' });
    expect(buttons.find((b) => b.command === 'fx.CmdSupplyLines')?.state).not.toBe('hidden');
    expect(limited.host.currentWorld!.content.roster?.objects.has('fx.CommandCenter')).toBe(true);
  });

  it('the snapshot the client decodes was encoded for player 1', async () => {
    const { host, client } = wire();
    await client.init({ kind: 'fixture', fixture: 'base', seed: 1, spawns: SPAWN });
    host.stepOnce();
    expect(client.store.cur.size).toBe(1);
  });

  it('the match plays the twelve-side roster unless the page asks for the m6b or the core one (decisions M6b-D5 and G-D7)', () => {
    const core = { objects: ['zh.A'], upgrades: [] };
    const m6b = { objects: ['zh.A', 'zh.B'], upgrades: [] };
    const all = { objects: ['zh.A', 'zh.B', 'zh.C'], upgrades: [] };
    expect(chooseRoster(null, core, m6b, all)).toBe(all);
    expect(chooseRoster('all', core, m6b, all)).toBe(all);
    expect(chooseRoster('m6b', core, m6b, all)).toBe(m6b);
    expect(chooseRoster('core', core, m6b, all)).toBe(core);
    // a build without a file falls back down the chain
    expect(chooseRoster(null, core, m6b, undefined)).toBe(m6b);
    expect(chooseRoster(null, core, undefined, undefined)).toBe(core);
    expect(chooseRoster('m6b', core, undefined, all)).toBe(core);
    // the old three-argument calls still mean what they meant
    expect(chooseRoster(null, core, m6b)).toBe(m6b);
    expect(chooseRoster('core', core, m6b)).toBe(core);
    // the rosters are named by the game's manifest, and the files it names exist
    const zh = contentSetOf(JSON.parse(readFileSync(new URL('../../../content/games/zh.json', import.meta.url), 'utf8')));
    expect(zh.roster).toBe('zh-all-sides');
    expect(zh.rosterAliases).toEqual({ core: 'zh-core-m6', m6b: 'zh-usa-china-m6b' });
    for (const stem of [zh.roster, ...Object.values(zh.rosterAliases)]) expect(existsSync(new URL(`../../../content/rosters/${stem}.json`, import.meta.url)), stem as string).toBe(true);
    const source = readFileSync(new URL('../src/app.ts', import.meta.url), 'utf8');
    expect(source).toMatch(/roster: matchRoster\(\)/); // the setup message carries whatever the choice returned
  });
});
