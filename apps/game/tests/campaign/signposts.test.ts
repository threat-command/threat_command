// Where a mission sends the person, the map says so (a new player on Landfall heard "I've marked the haul yard" and saw no marker). The rings run through the real `MissionRun`, fed
// the sim's objective states, so what is asserted is what the App is handed to draw.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MissionDoc, ObjectiveState } from '@threat-command/packs';
import type { ShownArea } from '../../src/ui/theme2050/campaign/areas';
import { MissionRun } from '../../src/ui/theme2050/campaign/run';
import type { MissionRunDeps } from '../../src/ui/theme2050/campaign/run';
import { missionFiles, REPO } from '../../../../tools/content/lib/missions';

const docOf = (act: number, id: string): MissionDoc => JSON.parse(readFileSync(join(REPO, `content/campaign/act${act}/${id}.json`), 'utf8')) as MissionDoc;

/** A running mission with only its map rings wired: `give` hands it the sim's objective states, `rings` is what the map holds. */
function run(doc: MissionDoc, fresh = true): { give(states: Record<string, ObjectiveState>): void; rings(): readonly ShownArea[] } {
  let rings: readonly ShownArea[] = [];
  const nothing = (): void => {};
  const words = { say: () => null, objective: () => ({ title: '', runs: [] }), timer: () => '', brief: () => null, debrief: () => null };
  const mission = new MissionRun({ doc, fresh, difficulty: 'easy', words: words as unknown as MissionRunDeps['words'], view: { show: nothing, result: nothing, hide: nothing }, mark: nothing, save: nothing, areas: (a) => { rings = a; } });
  return {
    give: (states) => mission.frame({ tick: 1, outcome: null, mission: { id: doc.id, ended: null, objectives: doc.objectives.map((o) => ({ id: o.id, state: states[o.id] ?? o.start })) } as never }),
    rings: () => rings,
  };
}

const named = (rings: readonly ShownArea[]): string[] => rings.map((a) => `${a.name}@${a.x},${a.y}`).sort();

describe('1.1 Landfall', () => {
  const doc = docOf(1, 'landfall');
  const objects = (JSON.parse(readFileSync(join(REPO, 'content/maps/core/redcut/map.json'), 'utf8')) as { objects: { template: string; pos: [number, number] }[] }).objects;

  it('rings the home docks at the start, then the haul yard things when their line plays', () => {
    const game = run(doc);
    expect(named(game.rings())).toEqual(['Supply dock@394,691', 'Supply dock@691,394']);
    game.give({ cannon: 'active', factory: 'active' });
    expect(named(game.rings())).toEqual(['Quarry cannon@2375,580', 'Supply dock@2400,1060', 'Supply dock@394,691', 'Supply dock@691,394', 'War Factory@2400,1460']);
    game.give({ establish: 'complete', cannon: 'complete', factory: 'active' });
    expect(named(game.rings())).toEqual(['Supply dock@2400,1060', 'War Factory@2400,1460']);
  });

  it('puts each named ring on that thing on the map', () => {
    const template: Record<string, string> = { 'Supply dock': 'u2050.SupplyDock', 'Quarry cannon': 'u2050.obj.MisfireCannon', 'War Factory': 'u2050.obj.WarFactory' };
    for (const m of doc.marks!.filter((x) => x.name !== 'Kiln pit')) {
      const [x, y] = m.at as [number, number];
      expect(objects.some((o) => o.template === template[m.name!] && Math.hypot(o.pos[0] - x, o.pos[1] - y) < 2), `${m.name} at ${x},${y}`).toBe(true);
    }
  });

  it('rings them in a loaded game too', () => {
    const game = run(doc, false);
    game.give({ establish: 'complete', hold: 'complete', break: 'active' });
    expect(named(game.rings())).toEqual(['Kiln pit@4000,800']);
  });
});

/**
 * Every spoken line or objective hint that talks of a mark, a ring or the radar, and what holds it: the places (`area` id or `x,y`) that must be ringed when it shows, `ping` (each
 * trigger saying it marks the radar), or `game` (it means something the game itself draws, not a mission mark). A new such line fails here until it has a row.
 */
const PROMISE = /\bI(?:'|’| ha)ve marked\b|\bareas?\b[^.]*\bmarked\b|\bon (?:your|the) (?:radar|scope)\b|\blit up\b|\bringed\b|\brings?\b/i;
const FAULTS = ['faultA', 'faultB', 'faultC', 'faultD'];
const PROMISES: Record<string, readonly string[] | 'ping' | 'game'> = {
  'landfall.say.yard': ['2375,580', '2400,1460', '2400,1060'],
  'landfall.say.last': 'ping',
  'dark-harbour.say.last': 'ping',
  'dark-harbour.say.power': ['relaySite'],
  // the Misfire Cannon's own range
  'ford.say.cannon': 'game',
  'ford.say.cannonAgain': 'game',
  'burned-out.objective.settle': ['marlPit', 'millrace'],
  'contagion.objective.core': ['coreGuard'],
  'contagion.say.coreMarked': ['coreGuard'],
  'rail-ghosts.objective.trains': ['eCut', 'wCut', 'eTower', 'wTower'],
  'rail-ghosts.say.intro': ['eCut', 'eTower', 'wTower'],
  'rail-ghosts.say.depart1': ['eCut', 'eTower'],
  'rail-ghosts.say.alarme': ['eTower'],
  'rail-ghosts.say.alarmw': ['wTower'],
  'deep-bore.objective.find': ['hubLook'],
  'deep-bore.say.pull': ['hubLook'],
  'redcut.objective.hold': ['worksRing'],
  'redcut.objective.look': ['worksEdge'],
  'redcut.say.raid': ['worksRing'],
  'redcut.say.holdBrokenRing': ['worksRing'],
  'the-line.objective.scout': ['overpass'],
  'audit.objective.hunt': FAULTS,
  'audit.say.faults': FAULTS,
  'audit.say.foundA': 'ping',
  'audit.say.foundB': 'ping',
  'audit.say.foundC': 'ping',
  'audit.say.foundD': 'ping',
  'blackout.objective.hub': ['ring'],
  'blackout.say.intro': ['ring'],
  'blackout.say.ring': ['ring'],
  'blackout.say.failoverLog': ['relayN', 'relayS'],
  // the Mesh ring's guns going dark
  'blackout.say.won': 'game',
  'boot.objective.hollow': ['hollow'],
};

/** The words cards of one mission: id to the card's text. */
function cardsOf(words: string): Map<string, string> {
  const text = readFileSync(join(REPO, `content/campaign/words/${words}.md`), 'utf8');
  return new Map(text.split(/^## /m).slice(1).map((part) => {
    const [id, ...lines] = part.split('\n');
    return [id!.trim(), lines.filter((l) => !/^(kicker|title|topic):/.test(l)).join(' ').trim()];
  }));
}

const missions = missionFiles(REPO).map((f) => JSON.parse(readFileSync(f, 'utf8')) as MissionDoc);
const promising = missions.flatMap((doc) => [...cardsOf(doc.words)].filter(([id, text]) => /\.(say|objective)\./.test(id) && PROMISE.test(text)).map(([id]) => ({ doc, id })));

describe('a line that speaks of a mark gets one', () => {
  it('covers all 21 missions, with a row for each such line and no stale row', () => {
    expect(missions).toHaveLength(21);
    expect(promising.map((p) => p.id).sort()).toEqual(Object.keys(PROMISES).sort());
  });

  it.each(promising.map((p) => [p.id, p] as const))('%s', (id, { doc }) => {
    const held = PROMISES[id];
    if (held === undefined || held === 'game') return;
    const [, kind, key] = id.split('.') as [string, string, string];
    // a `brokenSay` line is said by the hold it guards, not by an action
    const saying = doc.triggers.filter((t) => t.do.some((a) => a.type === 'say' && a.line === key) || JSON.stringify(t.when).includes(`"brokenSay":"${key}"`));
    if (kind === 'say') expect(saying.length, 'the line is said').toBeGreaterThan(0);
    if (held === 'ping') {
      for (const t of saying) expect(t.do.some((a) => a.type === 'ping' || a.type === 'pingStanding'), t.id).toBe(true);
      return;
    }
    // the states when it shows: a hint with its objective open; a line with what its trigger has just done
    const moments = kind === 'objective' ? [{ [key]: 'active' as ObjectiveState }]
      : saying.map((t) => Object.fromEntries(t.do.flatMap((a) => (a.type === 'objective' ? [[a.id, a.state] as const] : []))));
    for (const states of moments) {
      const game = run(doc);
      game.give(states);
      const ringed = game.rings().map((a) => `${a.x},${a.y}`);
      for (const place of held) {
        const c = doc.areas.find((a) => a.id === place)?.circle;
        expect(ringed, place).toContain(c === undefined ? place : `${c[0]},${c[1]}`);
      }
    }
  });
});

/** The rings that carry no name, each with why. Everything else a mission rings says what it is, on the ground and on the radar. */
const UNNAMED: Record<string, string> = {
  'rail-ghosts.eTower': "a tower's detection range, to stay out of: the tower stands in it",
  'rail-ghosts.wTower': "a tower's detection range, to stay out of: the tower stands in it",
  // the halls stand in pairs and each pair's rings cross, so one name over the farther ring speaks for both
  'turbine-hall.hall1': 'under "South halls" (hall2)',
  'turbine-hall.hall3': 'under "Middle halls" (hall4)',
  'turbine-hall.hall5': 'under "North halls" (hall6)',
};

describe('a ring says what it is', () => {
  it('every shown area and every mark has a name, or a reason above for having none', () => {
    const bare = missions.flatMap((doc) => [
      ...doc.areas.filter((a) => a.shown === true && a.name === undefined).map((a) => `${doc.id}.${a.id}`),
      ...(doc.marks ?? []).filter((m) => m.name === undefined).map((m) => `${doc.id}.${String(m.at)}`),
    ]);
    expect(bare.sort()).toEqual(Object.keys(UNNAMED).sort());
  });

  it('a pair of halls shares a name because their rings cross, and it stands over the farther one', () => {
    const halls = docOf(2, 'turbine-hall').areas;
    const of = (id: string) => halls.find((a) => a.id === id)!;
    for (const [bare, over] of [['hall1', 'hall2'], ['hall3', 'hall4'], ['hall5', 'hall6']] as const) {
      const [a, b] = [of(bare), of(over)];
      expect(Math.hypot(a.circle[0] - b.circle[0], a.circle[1] - b.circle[1])).toBeLessThan(a.circle[2] + b.circle[2]);
      expect(b.circle[1], over).toBeGreaterThan(a.circle[1]); // +y is up the screen
      expect(b.name, over).toMatch(/ halls$/);
    }
  });
});
