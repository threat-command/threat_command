// Campaign act 3, A5 (docs/plans/campaign-act3.md section 3): an object with `later: true` stays out of the world until a `placeObjects` action names its team. It is then
// created at its exact point, complete, and recorded under the team on the trigger's tick. A unit standing in its footprint can still leave. A checkpoint taken before and
// after the placement restores with the same hashes and runs the same 300 ticks. A player-sourced `mission.placeObjects` is refused `missionOnly`.
import { describe, expect, it } from 'vitest';
import type { MissionDoc, MissionObject } from '@threat-command/packs/sim';
import { CONSTRUCTION_COMPLETE } from '../../src';
import type { SimObject } from '../../src';
import { missionDoc, missionWorld } from './missionWorld';
import type { MissionWorld } from './missionWorld';

const RAIL = 'u2050.RailBattery';
const LATE: MissionObject[] = [
  { team: 'late', owner: 2, template: RAIL, at: [600, 600], later: true },
  { team: 'late', owner: 2, template: RAIL, at: [900, 900], later: true },
  { team: 'mixed', owner: 2, template: RAIL, at: [300, 900] },
  { team: 'mixed', owner: 2, template: RAIL, at: [900, 300], later: true },
];

/** A Levy of slot 1 stands on the landing's centre, where the first later structure is placed. */
const doc = (over: Partial<MissionDoc> = {}): MissionDoc => missionDoc({
  units: [{ team: 'party', owner: 1, at: 'landing', units: [{ template: 'u2050.Levy', count: 1 }] }],
  objects: LATE,
  objectives: [{ id: 'o', kind: 'primary', start: 'active' }],
  triggers: [
    { id: 'place', when: [{ type: 'time', atLeast: 1 }], do: [{ type: 'placeObjects', team: 'late' }] },
    { id: 'mix', when: [{ type: 'time', atLeast: 2 }], do: [{ type: 'placeObjects', team: 'mixed' }] },
  ],
  ...over,
});

const railsOf = (g: MissionWorld, owner: number): SimObject[] => g.world.objectsOf(owner).filter((o) => o.template.id === RAIL);
const membersOf = (g: MissionWorld, team: string): number[] => [...(g.world.missionState?.teams.find((t) => t.id === team)?.members ?? [])];
const placedAt = (g: MissionWorld): number | undefined => g.world.commandLog().find((l) => l.command.type === 'mission.placeObjects')?.tick;

describe('a later object is absent until its team is placed', () => {
  it('at the start only the start objects of a mixed team stand: the later ones are not in the world or the record', () => {
    const g = missionWorld(doc());
    expect(railsOf(g, 2).map((o) => [o.pos.x, o.pos.y])).toEqual([[300, 900]]);
    expect(membersOf(g, 'late')).toEqual([]);
    expect(membersOf(g, 'mixed')).toEqual([railsOf(g, 2)[0]?.id]);
  });

  it('the trigger places the team on its own tick: at the exact points, complete, and recorded under the team', () => {
    const g = missionWorld(doc());
    g.run(29);
    expect(railsOf(g, 2).length).toBe(1);
    expect(placedAt(g)).toBeUndefined();
    g.run(1);
    const tick = placedAt(g);
    expect(tick).toBe(30);
    const placed = railsOf(g, 2).filter((o) => (o.pos.x === 600 && o.pos.y === 600) || (o.pos.x === 900 && o.pos.y === 900));
    expect(placed.map((o) => [o.pos.x, o.pos.y]).sort()).toEqual([[600, 600], [900, 900]]);
    for (const o of placed) expect(o.constructionPercent).toBe(CONSTRUCTION_COMPLETE);
    expect(membersOf(g, 'late')).toEqual(placed.map((o) => o.id));
  });

  it('a mixed team keeps its start object and gains its later one when its own trigger fires', () => {
    const g = missionWorld(doc());
    g.run(70);
    const rails = railsOf(g, 2);
    expect(rails.map((o) => [o.pos.x, o.pos.y]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!)).toEqual([[300, 900], [600, 600], [900, 300], [900, 900]]);
    const mixed = rails.filter((o) => (o.pos.x === 300 && o.pos.y === 900) || (o.pos.x === 900 && o.pos.y === 300)).map((o) => o.id);
    expect(membersOf(g, 'mixed')).toEqual(mixed);
  });
});

describe('a unit standing in a placed footprint can leave', () => {
  it('the Levy on the placement point walks out to the ridge after the structure goes up', () => {
    const g = missionWorld(doc());
    const levy = g.world.objectsOf(1).find((o) => o.template.id === 'u2050.Levy');
    expect(levy).toBeDefined();
    g.run(30);
    expect(levy!.pos.x).toBe(600);
    g.world.enqueue({ type: 'move', player: 1, objects: [levy!.id], to: { x: 1500, y: 600 } });
    g.run(900);
    expect(g.world.get(levy!.id)).toBeDefined();
    expect(Math.hypot(levy!.pos.x - 1500, levy!.pos.y - 600)).toBeLessThan(40);
  });
});

describe('placement is a command the director alone issues, and it is deterministic', () => {
  it('a player-sourced mission.placeObjects is refused missionOnly and places nothing', () => {
    const g = missionWorld(doc({ triggers: [] }), { director: false });
    g.world.enqueue({ type: 'mission.placeObjects', player: 0, team: 'late' }, 'player');
    const events = g.run(3);
    expect(events.filter((e) => e.type === 'commandRejected').map((e) => (e as { reason: string }).reason)).toEqual(['missionOnly']);
    expect(membersOf(g, 'late')).toEqual([]);
    expect(railsOf(g, 2).length).toBe(1);
  });

  it('two worlds of the same setup agree every tick through the placement', () => {
    const a = missionWorld(doc());
    const b = missionWorld(doc());
    for (let i = 0; i < 90; i++) {
      a.world.step({ hash: true });
      b.world.step({ hash: true });
      expect(b.world.hash()).toBe(a.world.hash());
    }
  });
});

describe('a checkpoint before and after the placement restores and runs the same 300 ticks', () => {
  it.each([10, 60])('a checkpoint at tick %i: equal hashes, mission view, team records, then 300 ticks equal', (at) => {
    const a = missionWorld(doc());
    a.run(at);
    const saved = JSON.parse(JSON.stringify(a.world.checkpoint())) as ReturnType<MissionWorld['world']['checkpoint']>;
    const b = missionWorld(doc());
    b.world.restore(saved); // refuses itself on a differing hash or controllers hash
    expect(b.world.hash()).toBe(a.world.hash());
    expect(b.world.controllersHash()).toBe(a.world.controllersHash());
    expect(b.world.mission?.()).toEqual(a.world.mission?.());
    expect(b.world.missionState?.teams).toEqual(a.world.missionState?.teams);
    for (let i = 0; i < 300; i++) {
      a.world.step({ hash: true });
      b.world.step({ hash: true });
      expect([b.world.hash(), b.world.controllersHash(), b.world.mission?.()]).toEqual([a.world.hash(), a.world.controllersHash(), a.world.mission?.()]);
    }
  });
});

describe('the placed team counts for teamDestroyed', () => {
  it('a placed team is destroyed once its members are gone, and the trigger reads it (a no-op placement never fires it)', () => {
    const g = missionWorld(doc({
      triggers: [
        { id: 'place', when: [{ type: 'time', atLeast: 1 }], do: [{ type: 'placeObjects', team: 'late' }] },
        { id: 'gone', when: [{ type: 'teamDestroyed', team: 'late' }], do: [{ type: 'say', line: 'late team gone' }] },
      ],
    }));
    g.run(40);
    expect(g.ofType('missionSay')).toEqual([]);
    const ids = membersOf(g, 'late');
    expect(ids.length).toBe(2);
    g.world.enqueue({ type: 'debug.kill', player: 0, objects: ids });
    g.run(10);
    expect(g.ofType('missionSay').map((e) => e.line)).toEqual(['late team gone']);
  });
});
