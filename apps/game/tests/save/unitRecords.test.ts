import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { CHECKPOINT_FORMAT } from '@threat-command/sim';
import type { World, WorldCheckpoint } from '@threat-command/sim';
import { parseSave } from '@threat-command/client/save/format';
import { planOf, REPO, restoredOf, simSetupOfSave } from '../../../../scripts/testSaves/lib';
import { LOCAL_PLAYER } from '../../src/sim/protocol';
import type { FromSim, HostCheckpoint, RestorePlan, SimSetup } from '../../src/sim/protocol';
import { SimHost } from '../../src/sim/simHost';

type Credit = { id: number; template: string; units: number; structures: number };
type Seen = { owner: number; template: string; kind: 'unit' | 'structure' | 'other' };

function killCounter() {
  const seen = new Map<number, Seen>();
  const credits = new Map<number, Map<number, Credit>>();

  // Observe the actual steps, including tick-zero creations returned in the first step.
  // Replay posts no combat events, and live messages only show events visible to the local player.
  function observe(world: World) {
    const step = world.step.bind(world);
    world.step = (opts) => {
      const result = step(opts);
      for (const e of result.events) {
        if (e.type === 'objectCreated') {
          const kinds = world.content.template(e.template)?.kinds ?? [];
          const kind = kinds.some((k) => ['projectile', 'inert', 'crate'].includes(k)) ? 'other'
            : kinds.includes('structure') ? 'structure'
            : kinds.some((k) => ['infantry', 'vehicle', 'aircraft', 'hero', 'boat'].includes(k)) ? 'unit' : 'other';
          seen.set(e.id, { owner: e.owner, template: e.template, kind });
        } else if (e.type === 'ownerChanged') {
          const object = seen.get(e.id);
          if (object) object.owner = e.to;
        } else if (e.type === 'objectDied' && e.killer !== null) {
          // Keep dead objects: delayed hits can still earn credit. Captures do not move past credits.
          const killer = seen.get(e.killer);
          const victim = seen.get(e.victim);
          if (killer?.kind !== 'unit' || !victim || victim.kind === 'other' || killer.owner === 0 || victim.owner === 0
              || world.relationship(killer.owner, victim.owner) !== 'enemies') continue;
          const side = credits.get(killer.owner) ?? new Map<number, Credit>();
          credits.set(killer.owner, side);
          const record = side.get(e.killer) ?? { id: e.killer, template: killer.template, units: 0, structures: 0 };
          side.set(e.killer, record);
          if (victim.kind === 'unit') record.units++;
          else record.structures++;
        }
      }
      return result;
    };
  }

  return { observe, credits };
}

function load(setup: SimSetup, restore: RestorePlan, observe?: (world: World) => void) {
  const posted: FromSim[] = [];
  const h = new SimHost({ now: () => performance.now(), debugCommands: true, simVersion: 'test' }, (m) => { posted.push(m); });
  h.handle({ t: 'init', setup, restore });
  const error = posted.find((p) => p.t === 'error');
  if (error) throw Error(error.message);
  if (observe && h.currentWorld) observe(h.currentWorld);
  for (let i = 0; i < 10000 && h.isRestoring; i++) h.pump(i);
  const result = restoredOf(posted);
  const { tick, hash, controllersHash } = restore;
  expect(result).toMatchObject({ ok: true, tick, hash, controllersHash });
  return { h, posted, result };
}

type Loaded = ReturnType<typeof load>;

function inspect({ h, posted }: Loaded, ...ids: number[]) {
  h.handle({ t: 'select', ids });
  const m = posted.at(-1);
  if (m?.t !== 'ui') throw Error('No selection answer');
  return m.ui.inspect;
}

function saveCheckpoint({ h, posted }: Loaded) {
  h.handle({ t: 'save', id: 1 });
  const m = posted.at(-1);
  if (m?.t !== 'save' || m.state.checkpoint === null) throw Error('No checkpoint saved');
  return { simVersion: m.state.simVersion, tick: m.state.tick, json: m.state.checkpoint };
}

function checkpointOf(json: string): { world: WorldCheckpoint; host: HostCheckpoint } {
  return JSON.parse(json);
}

function expectCredits(json: string, credits: ReturnType<typeof killCounter>['credits']) {
  const rows = checkpointOf(json).host.stats?.credits;
  expect(rows).toHaveLength(credits.size);
  expect(new Map(rows?.map(([owner, records]) => [owner, new Map(records.map((r) => [r.id, r]))]))).toEqual(credits);
}

function ranked(records: Iterable<Credit>): Credit[] {
  return [...records].filter((r) => r.units > 0)
    .sort((a, b) => b.units - a.units || b.structures - a.structures || a.id - b.id);
}

it('rebuilds credits from a shipped pre-ledger save, restores new checkpoints and replays a missing ledger', async () => {
  const save = parseSave(JSON.parse(readFileSync(`${REPO}content/test-saves/argent-1v1-hard-mid.tcsave`, 'utf8')));
  const setup = await simSetupOfSave(save);
  if (setup.kind !== 'rules') throw Error('Expected a 2050 rules save');
  const objects = setup.files.objects?.entries as readonly { id: string; label?: string }[] | undefined;
  const labels = new Map(objects?.map((o) => [o.id, o.label]));
  const plan = await planOf(save, false);
  const { observe, credits } = killCounter();
  const replay = load(setup, plan, observe);
  expect(replay.result).toMatchObject({ via: 'replay', from: 0 });
  const world = replay.h.currentWorld!;
  const localRecords = ranked(credits.get(LOCAL_PLAYER)?.values() ?? []);
  const localMvp = localRecords[0];
  const unit = localRecords.find(({ id }) => world.get(id)?.owner === LOCAL_PLAYER);
  const friend = world.objects().find((o) => o.owner === LOCAL_PLAYER && o.id !== unit?.id && o.template.kinds.includes('selectable'));
  const enemy = world.objects().find((o) => world.relationship(LOCAL_PLAYER, o.owner) === 'enemies' && o.template.kinds.includes('vehicle'));
  if (!localMvp || !unit || !friend || !enemy) throw Error('Save needs a local MVP, a live credited ally, another ally and an enemy vehicle');
  const expectSelection = (loaded: Loaded) => {
    expect(inspect(loaded, unit.id)[0]).toMatchObject({ id: unit.id, kills: unit.units });
    expect(inspect(loaded, friend.id, unit.id).map((o) => o.kills)).toEqual([undefined, undefined]);
    const enemyInspect = inspect(loaded, enemy.id)[0];
    expect(enemyInspect).toMatchObject({ id: enemy.id });
    expect(enemyInspect).not.toHaveProperty('kills');
  };
  expectSelection(replay);
  const { simVersion, json, tick } = saveCheckpoint(replay);
  expectCredits(json, credits);
  const reload = (json: string) => load(setup, { ...plan, state: { simVersion, format: CHECKPOINT_FORMAT, checkpoints: [{ tick, json }] } });
  const restored = reload(json);
  expect(restored.result).toMatchObject({ via: 'checkpoint', from: plan.tick });
  expectSelection(restored);
  expectCredits(saveCheckpoint(restored).json, credits);

  const old = checkpointOf(json);
  delete old.host.stats?.credits;
  const fallback = reload(JSON.stringify(old));
  expect(fallback.result).toMatchObject({ via: 'replay', from: 0, fallback: expect.stringContaining('missing unit kill records') });
  expectSelection(fallback);
  const endWorld = fallback.h.currentWorld!;
  observe(endWorld); // Add any battle deaths between the save tick and game over to the replay count.
  if (endWorld.get(localMvp.id)) fallback.h.handle({ t: 'command', command: { type: 'debug.kill', player: LOCAL_PLAYER, objects: [localMvp.id] } });
  fallback.h.handle({ t: 'qa', action: 'killStructures', player: enemy.owner });
  const gameOver = () => fallback.posted.find((p) => p.t === 'gameOver');
  for (let i = 0; i < 30 && !gameOver(); i++) fallback.h.stepOnce();
  expect(endWorld.get(localMvp.id)).toBeUndefined();
  const mvps = save.meta.players.map(({ player }) => {
    const best = ranked(credits.get(player)?.values() ?? [])[0];
    if (!best) throw Error(`Save needs an MVP for player ${player}`);
    return [player, { ...best, name: labels.get(best.template) ?? best.template.slice(6) }];
  });
  expect(mvps[0]?.[1]).toMatchObject({ id: localMvp.id });
  expect(gameOver()?.stats.map((s) => [s.player, s.stats.mvp])).toEqual(mvps);
}, 120_000);
