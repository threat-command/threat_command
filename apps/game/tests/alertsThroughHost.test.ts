// The "last alert" key (2050 review step 6, K3) through the real path a game uses: the sim host plays a 2050 game, its tick messages go to the page's SimClient (decoder and
// snapshot store), the App's per-frame alert tracking reads the store (`app.ts`, `alerts.note(store.prev, store.cur, ...)` once per new tick) and Tab asks `alerts.next()`.
// A damaged own unit must leave an alert behind; a damaged enemy unit must not.
import { readFileSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile, decodeFolder } from '../../../packages/mapkit/src';
import { loadPalette } from '../../../packages/mapkit/cli/fixtureHost';
import { contentSetOf } from '../../../packages/client/src/content/contentSet';
import { AlertLog } from '../../../packages/client/src/input/alerts';
import { bundledRulesFiles, nativeRulesSource } from '../src/games/native2050';
import { nativeSlots } from '../src/games/nativeSlots';
import { UrlMapPackSource } from '../src/games/placeholder2050';
import { trackAlerts } from '../src/sim/alertTracker';
import { SimClient } from '../src/sim/client';
import type { WorkerLike } from '../src/sim/client';
import { LOCAL_PLAYER } from '../src/sim/protocol';
import type { FromSim, SimSetup } from '../src/sim/protocol';
import { SimHost } from '../src/sim/simHost';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const game = contentSetOf(JSON.parse(readFileSync(join(ROOT, 'content/games/2050.json'), 'utf8')) as Record<string, unknown>);
const rosterFile = JSON.parse(readFileSync(join(ROOT, 'content/rosters/u2050-skirmish.json'), 'utf8')) as { objects: string[]; upgrades: string[] };
const diskFetch = async (url: string) => {
  const path = url.replace(/\?.*$/, '').replace(/^\/@fs/, '');
  try {
    const buf = await readFile(path.startsWith(ROOT) ? path : join(ROOT, path.replace(/^\//, '')));
    return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer };
  } catch { return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }; }
};

describe('Tab (last alert) through the sim host, the client and the App\'s alert tracking', () => {
  let input: Awaited<ReturnType<typeof compile>>;
  beforeAll(async () => {
    const dir = join(ROOT, 'content/maps/fixtures/s-2p-12');
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    input = await compile(await decodeFolder(files), { palette: loadPalette('u2050') });
  });

  it.each([1, 4])('a damaged own unit is in the alert log, a damaged enemy unit is not, with %i ticks between two frames', async (ticksPerFrame) => {
    const files = await nativeRulesSource(game.label, game.layout, new UrlMapPackSource(bundledRulesFiles(), diskFetch)).buildRules();
    // the host posts to the client the way the worker's port does
    const client = new SimClient({ postMessage: () => undefined, addEventListener: () => undefined, terminate: () => undefined } as WorkerLike, () => 0);
    const host = new SimHost({ now: () => 0 }, (m: FromSim) => client.onMessage(m));
    const slots = nativeSlots(2, 'u2050.FactionArgent', 'u2050.FactionKiln');
    const setup: SimSetup = {
      kind: 'rules', seed: 64, files, spawns: [], map: input.mapInput(), roster: { objects: rosterFile.objects, upgrades: rosterFile.upgrades },
      skirmish: {
        faction: slots[0]!.faction, start: 1, opponent: { kind: 'none' }, startingCash: 10000,
        slots: slots.map((s) => (s.human ? { kind: 'human' as const, difficulty: null, faction: s.faction, color: s.color, start: s.start } : { kind: 'ai' as const, difficulty: 'normal' as const, faction: s.faction, color: s.color, start: s.start })),
      },
    };
    host.handle({ t: 'init', setup });
    const world = host.currentWorld!;
    // the App's alert tracking, as `app.ts` wires it; a "frame" is the moment the player presses Tab
    const alerts = new AlertLog();
    trackAlerts(client, () => alerts, LOCAL_PLAYER);
    for (let i = 0; i < 40; i++) host.stepOnce();
    expect(client.errors).toEqual([]);
    expect(client.store.cur.size).toBeGreaterThan(0);
    const own = world.objects().filter((o) => o.owner === LOCAL_PLAYER && client.store.cur.get(o.id)?.selectable === true).sort((a, b) => a.id - b.id);
    const enemy = world.objects().filter((o) => o.owner === 2).sort((a, b) => a.id - b.id);
    expect(own.length).toBeGreaterThan(0);
    expect(enemy.length).toBeGreaterThan(0);
    const hurt = (id: number): void => world.damage(id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 10, weapon: null });

    hurt(enemy[0]!.id);
    for (let i = 0; i < ticksPerFrame; i++) host.stepOnce();
    expect(alerts.next(), 'no alert for the enemy').toBeNull();

    // the hit lands on the first tick of the frame; the frame then draws the newest tick, the way a slow page does
    hurt(own[0]!.id);
    const before = client.store.cur.get(own[0]!.id)!;
    for (let i = 0; i < ticksPerFrame; i++) host.stepOnce();
    const now = client.store.cur.get(own[0]!.id)!;
    expect(now.health, 'the own unit lost health in the snapshot').toBeLessThan(before.health);
    const alert = alerts.next();
    expect(alert, 'Tab has an alert to go to').not.toBeNull();
    expect(alert!.id).toBe(own[0]!.id);
  }, 120_000);
});
