// Writes content/campaign/act2/rail-ghosts.json (mission 2.2): the timetable, the two lines and their signal towers (docs/plans/campaign-act2.md section 2).
// The trains' departures and legs are generated so the timetable lives in one place; the output is committed. Run: `npx tsx tools/mission/act2/railGhosts.ts`.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../content/campaign/act2/rail-ghosts.json');

type Scaled = number | { easy: number; normal: number; hard: number };
const s = (easy: number, normal: number, hard: number): Scaled => ({ easy, normal, hard });
type C = readonly [number, number, number];
const circle = (id: string, c: C, shown = false) => ({ id, circle: [...c], ...(shown ? { shown: true } : {}) });

/**
 * Two lines run out of the roundhouse yard (every train spawns there, 2,200 from the drop): a cutting just outside the yard and outside every ring, then a signal tower whose ring
 * radius is the Hark's detection range (500), then the yard the line ends in. Nothing on a line is within 480 of the map's Misfire Cannon or 180 of a Drone Tower (neutral, they fire at anyone).
 */
const LINES: Record<'e' | 'w', { cut: C; tower: C; yard: C }> = {
  e: { cut: [3450, 2850, 90], tower: [4150, 2900, 500], yard: [4350, 2500, 150] },
  w: { cut: [2550, 2850, 90], tower: [1850, 2900, 500], yard: [1650, 2500, 150] },
};
type Line = keyof typeof LINES;
const LINE_IDS = Object.keys(LINES) as Line[];

const areas = [
  circle('drop', [3000, 800, 250]),
  circle('round', [3000, 3000, 250]),
  ...LINE_IDS.flatMap((l) => [circle(`${l}Cut`, LINES[l].cut), circle(`${l}Tower`, LINES[l].tower, true), circle(`${l}Yard`, LINES[l].yard)]),
];

/** Eight trains, one a minute from 1:30, alternating lines. The first is haulers only. */
const TRAINS: { line: Line; at: number; haulers: Scaled; rams: Scaled }[] = [
  { line: 'e', at: 90, haulers: s(4, 4, 5), rams: 0 },
  { line: 'w', at: 150, haulers: s(4, 4, 5), rams: s(0, 1, 1) },
  { line: 'e', at: 210, haulers: s(5, 5, 5), rams: s(1, 1, 2) },
  { line: 'w', at: 270, haulers: s(5, 5, 5), rams: s(1, 1, 2) },
  { line: 'e', at: 330, haulers: s(5, 5, 6), rams: s(1, 2, 2) },
  { line: 'w', at: 390, haulers: s(5, 5, 6), rams: s(2, 2, 3) },
  { line: 'e', at: 450, haulers: s(6, 6, 6), rams: s(2, 3, 3) },
  { line: 'w', at: 510, haulers: s(6, 6, 6), rams: s(2, 3, 3) },
];
const ARMOURED_AT = 600;
const NEED = s(3, 4, 5);

const units: unknown[] = [
  { team: 'strike', owner: 1, at: 'drop', units: [
    { template: 'u2050.Jack', count: 2 }, { template: 'u2050.Partisan', count: s(10, 9, 8) }, { template: 'u2050.Barb', count: s(5, 5, 4) },
    { template: 'u2050.Tick', count: 2 }, { template: 'u2050.Snoop', count: 1 },
  ] },
  ...LINE_IDS.flatMap((l) => [
    { team: `${l}Hark`, owner: 2, at: `${l}Tower`, units: [{ template: 'u2050.Hark', count: 1 }] },
    { team: `${l}Guard`, owner: 2, at: `${l}Tower`, units: [{ template: 'u2050.Levy', count: s(3, 4, 6) }, { template: 'u2050.Breaker', count: s(1, 2, 3) }, { template: 'u2050.Ram', count: s(0, 1, 1) }] },
  ]),
];

/** The cover. A placed Caravan has nothing carried, so its Unpack is refused (the plan's "confirm in the build"); a placed Cache packs into a Caravan (always), and unpacks again where it is parked. */
const objects = [{ team: 'cache', owner: 1, template: 'u2050.Cache', at: [3000, 690] }];

const teams: unknown[] = [
  ...TRAINS.map((t, i) => ({ id: `train${i + 1}`, owner: 2, units: [{ template: 'u2050.Hauler', count: t.haulers }, ...(t.rams === 0 ? [] : [{ template: 'u2050.Ram', count: t.rams }])] })),
  { id: 'armoured', owner: 2, units: [{ template: 'u2050.Hark', count: 1 }, { template: 'u2050.Thresher', count: s(1, 2, 2) }, { template: 'u2050.Ram', count: s(2, 3, 4) }] },
];

const timers = [{ id: 'next', shown: true }, { id: 'last', shown: true }];
const objectives = [{ id: 'trains', kind: 'primary', start: 'active' }, { id: 'armoured', kind: 'optional', start: 'active' }];

const say = (line: string) => ({ type: 'say', line });
const triggers: unknown[] = [];
triggers.push({
  id: 'open', when: [{ type: 'time', atLeast: 1 }],
  do: [
    { type: 'startTimer', timer: 'last', seconds: s(780, 750, 720) },
    { type: 'startTimer', timer: 'next', seconds: TRAINS[0]!.at - 1 },
    ...LINE_IDS.flatMap((l) => [{ type: 'orderTeam', team: `${l}Guard`, order: 'guard', to: `${l}Tower` }, { type: 'orderTeam', team: `${l}Hark`, order: 'guard', to: `${l}Tower` }]),
    say('intro'),
  ],
});
triggers.push({ id: 'board', when: [{ type: 'time', atLeast: 20 }], do: [say('board')] });
TRAINS.forEach((t, i) => {
  const k = i + 1;
  const next = i + 1 < TRAINS.length ? TRAINS[i + 1]!.at : ARMOURED_AT;
  triggers.push({
    id: `depart${k}`, when: [{ type: 'time', atLeast: t.at }],
    do: [
      { type: 'spawnTeam', team: `train${k}`, at: 'round' },
      { type: 'orderTeam', team: `train${k}`, order: 'move', to: `${t.line}Yard`, via: [`${t.line}Cut`, `${t.line}Tower`] },
      { type: 'startTimer', timer: 'next', seconds: next - t.at },
      say(k === 1 ? 'depart1' : 'depart'),
    ],
  });
});
for (const l of LINE_IDS) {
  triggers.push({
    id: `alarm${l}`, when: [{ type: 'areaHas', area: `${l}Tower`, player: 1, count: 1 }],
    do: [{ type: 'orderTeam', team: `${l}Guard`, order: 'attackMove', to: `${l}Tower` }, say(`alarm${l}`)],
  });
}
const trainsDown = TRAINS.map((_, i) => ({ type: 'teamDestroyed', team: `train${i + 1}` }));
triggers.push({ id: 'firstHit', when: [{ type: 'atLeast', count: 1, of: trainsDown }], do: [say('firstHit')] });
triggers.push({ id: 'armouredSoon', when: [{ type: 'time', atLeast: ARMOURED_AT - 30 }], do: [{ type: 'camera', to: 'round' }, say('armouredSoon')] });
triggers.push({
  id: 'armoured', when: [{ type: 'time', atLeast: ARMOURED_AT }],
  do: [
    { type: 'spawnTeam', team: 'armoured', at: 'round' },
    { type: 'orderTeam', team: 'armoured', order: 'attackMove', to: 'drop' },
    say('armoured'),
  ],
});
triggers.push({ id: 'armouredDown', when: [{ type: 'teamDestroyed', team: 'armoured' }], do: [{ type: 'objective', id: 'armoured', state: 'complete' }, say('armouredDown')] });
(['easy', 'normal', 'hard'] as const).forEach((d) => {
  const n = (NEED as { easy: number; normal: number; hard: number })[d];
  triggers.push({ id: `enough${d[0]!.toUpperCase()}${d.slice(1)}`, difficulty: [d], when: [{ type: 'atLeast', count: n, of: trainsDown }], do: [{ type: 'setFlag', name: 'enough' }] });
});
triggers.push({ id: 'won', when: [{ type: 'flag', name: 'enough' }], do: [{ type: 'objective', id: 'trains', state: 'complete' }, say('won'), { type: 'end', result: 'win' }] });
triggers.push({ id: 'strikeLost', when: [{ type: 'teamDestroyed', team: 'strike' }], do: [{ type: 'objective', id: 'trains', state: 'failed' }, say('strikeLost'), { type: 'end', result: 'lose' }] });
triggers.push({ id: 'timetableEnds', when: [{ type: 'timerDone', timer: 'last' }], do: [{ type: 'objective', id: 'trains', state: 'failed' }, say('timetableEnds'), { type: 'end', result: 'lose' }] });

const doc = {
  map: { core: 'ironvale' }, difficulty: { default: 'easy' }, setup: { cash: 0, superweapons: 'none' },
  players: [
    { slot: 1, kind: 'human', faction: 'fray', general: 'ghost-cell', start: 1, team: 1, base: 'none' },
    { slot: 2, kind: 'script', faction: 'kiln', team: 2, color: 1 },
  ],
  areas, units, objects, teams, timers, objectives, triggers,
};

// one entry per line for the long lists, as Act 1's files are written
const line = (v: unknown): string => JSON.stringify(v);
const list = (name: string, items: unknown[]): string => `  "${name}": [\n${items.map((i) => `    ${line(i)}`).join(',\n')}\n  ]`;
const text = [
  '{',
  `  "schema": "gen.mission/0", "id": "rail-ghosts", "version": 2, "number": "2.2", "act": 2, "words": "rail-ghosts",`,
  `  "after": ["dark-harbour"],`,
  `  "map": ${line(doc.map)}, "difficulty": ${line(doc.difficulty)}, "setup": ${line(doc.setup)},`,
  list('players', doc.players) + ',',
  list('areas', doc.areas) + ',',
  list('units', doc.units) + ',',
  list('objects', doc.objects) + ',',
  list('teams', doc.teams) + ',',
  `  "timers": ${line(doc.timers)},`,
  `  "objectives": ${line(doc.objectives)},`,
  list('triggers', doc.triggers),
  '}',
  '',
].join('\n');
writeFileSync(OUT, text);
console.log(`wrote ${OUT}`);
