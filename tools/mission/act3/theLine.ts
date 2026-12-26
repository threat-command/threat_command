// Writes content/campaign/act3/the-line.json (mission 3.3 "The Line", docs/plans/campaign-act3.md section 2) from the station table below: the machine line crew's route is one chain of triggers
// (arrive, stop, place the relay, move on), the same for every leg, so the legs are generated and the file is committed. Run from the repo root: npx tsx tools/mission/act3/theLine.ts
// The route: all four crew teams walk to station 1 and station 2 (the overpass) together, then the north-west pair (asmA, escortA) takes the west branch and the pair asmB, escortB the south branch.
import { writeFileSync } from 'node:fs';

const OUT = 'content/campaign/act3/the-line.json';
/** The stop at each station, in seconds: the shown timer is the line's own clock (the plan's "Line closes in" clock is dropped). */
export const STOP = 60;

interface Station { id: string; at: [number, number]; /** Where the relay's Reactor and its Sentinel stand: on the low ground at the foot of the motorway embankment, 240 to 260 off the stop (the motorway is 120 wide between walls and a structure on it plugs it: the crew then has to go round, or cannot). */ relayAt: [[number, number], [number, number]]; /** The relay team placed there, and the stop timer that runs before it goes up. */ relay: string; timer: string; /** The branch that stops here: absent for the two shared stations. */ branch?: 'a' | 'b' }
// The map's neutral guns fire at anyone: the Misfire Cannon (range 480) at (2400,943) and (2400,3857) and the Drone Tower (range 180) at (928,2400). A crew that stops inside one is shot to pieces with no player in the game, so the north and south
// stations sit past the cannons' reach and the west one past the tower's, on the same motorways (the plan's table puts them at the War Factories and the Tower themselves).
export const STATIONS: Station[] = [
  { id: 'northFactory', at: [2400, 1600], relayAt: [[2660, 1600], [2660, 1660]], relay: 'relay1', timer: 'stop1' },
  { id: 'overpass', at: [2400, 2400], relayAt: [[2490, 2490], [2310, 2310]], relay: 'relay2', timer: 'stop2' },
  { id: 'westTower', at: [1300, 2400], relayAt: [[1300, 2640], [1360, 2640]], relay: 'relay3a', timer: 'stop3a', branch: 'a' },
  { id: 'westEnd', at: [200, 2400], relayAt: [[200, 2640], [260, 2640]], relay: 'relay4a', timer: 'stop4a', branch: 'a' },
  { id: 'southFactory', at: [2400, 3200], relayAt: [[2660, 3200], [2660, 3140]], relay: 'relay3b', timer: 'stop3b', branch: 'b' },
  { id: 'southEnd', at: [2400, 4600], relayAt: [[2640, 4600], [2640, 4660]], relay: 'relay4b', timer: 'stop4b', branch: 'b' },
];

type Json = Record<string, unknown>;
const scaled = (easy: number, normal: number, hard: number) => ({ easy, normal, hard });
const inArea = (area: string, team: string) => ({ type: 'areaHas', area, team, count: 1 });
const gone = (team: string) => ({ type: 'teamDestroyed', team });
const alive = (team: string) => ({ type: 'not', of: gone(team) });
const say = (line: string) => ({ type: 'say', line });
const order = (team: string, to: string) => ({ type: 'orderTeam', team, order: team.startsWith('asm') ? 'move' : 'attackMove', to });

/** The relay of a station: a Reactor and a Sentinel on the shoulder beside it, owned by the machine script player (slot 2). */
const relayObjects = (s: Station): Json[] => [
  { team: s.relay, owner: 2, template: 'u2050.Reactor', at: s.relayAt[0], later: true },
  { team: s.relay, owner: 2, template: 'u2050.Sentinel', at: s.relayAt[1], later: true },
];

/** The two Assemblers' teams that have reached a station: the shared stations need either of them, a branch station its own. */
function arrived(s: Station): Json[] {
  if (s.branch === 'a') return [inArea(s.id, 'asmA')];
  if (s.branch === 'b') return [inArea(s.id, 'asmB')];
  return [{ type: 'atLeast', count: 1, of: [inArea(s.id, 'asmA'), inArea(s.id, 'asmB')] }];
}
/** The relay goes up only when the Assembler that built it is still alive: a shared relay needs either of the two. */
function builderAlive(s: Station): Json {
  if (s.branch === 'a') return alive('asmA');
  if (s.branch === 'b') return alive('asmB');
  return { type: 'any', of: [alive('asmA'), alive('asmB')] };
}

/** The names written over the shown rings (the client's alone). The branch stations stop short of their landmarks, so they are named for the road to them. */
const NAMES: Record<string, string> = { northFactory: 'Motorway', overpass: 'Overpass', westTower: 'Tower road', westEnd: 'West end', southFactory: 'Factory road', southEnd: 'North end' };
const area = (id: string, x: number, y: number, r: number, shown = false): Json => ({ id, circle: [x, y, r], ...(shown ? { shown: true } : {}), ...(NAMES[id] === undefined ? {} : { name: NAMES[id] }) });

/** The legs: after each relay, the crew moves on to the next station (the branches split after the overpass). */
function legs(): Json[] {
  const out: Json[] = [];
  const next: Record<string, { team: string; to: string }[]> = {
    northFactory: ['asmA', 'escortA', 'asmB', 'escortB'].map((team) => ({ team, to: 'overpass' })),
    overpass: [
      ...['asmA', 'escortA'].map((team) => ({ team, to: 'westTower' })),
      ...['asmB', 'escortB'].map((team) => ({ team, to: 'southFactory' })),
    ],
    westTower: ['asmA', 'escortA'].map((team) => ({ team, to: 'westEnd' })),
    southFactory: ['asmB', 'escortB'].map((team) => ({ team, to: 'southEnd' })),
  };
  for (const s of STATIONS) {
    const n = s.timer.slice(4);
    out.push({
      id: `arrive${n}`,
      when: arrived(s),
      do: [{ type: 'startTimer', timer: s.timer, seconds: STOP }, ...(s.id === 'southFactory' ? [say('street')] : [])],
    });
    const last = s.id === 'westEnd' || s.id === 'southEnd';
    out.push({
      id: `relay${n}`,
      when: [{ type: 'timerDone', timer: s.timer }, builderAlive(s)],
      do: [
        { type: 'placeObjects', team: s.relay },
        say(last ? `last${s.branch}` : `relay${n}`),
        ...(next[s.id] ?? []).map((o) => order(o.team, o.to)),
        ...(s.id === 'overpass' ? [{ type: 'camera', to: 'overpass' }] : []),
        ...(last ? [{ type: 'end', result: 'lose' }] : []),
      ],
    });
  }
  return out;
}

const doc = {
  schema: 'gen.mission/0',
  id: 'the-line',
  version: 1,
  number: '3.3',
  act: 3,
  words: 'the-line',
  after: ['redcut'],
  map: { core: 'ashgrove' },
  difficulty: { default: 'easy' },
  setup: { cash: 4000, superweapons: 'none' },
  players: [
    { slot: 1, kind: 'human', faction: 'kiln', general: 'host', start: 2, team: 1, base: 'none' },
    { slot: 2, kind: 'script', faction: 'null-directive', team: 2, color: 6 },
  ],
  areas: [
    area('camp', 800, 4000, 300),
    area('crawlerPad', 740, 4060, 80),
    area('crewYard', 4000, 800, 220),
    ...STATIONS.map((s) => area(s.id, s.at[0], s.at[1], 150, true)),
  ],
  units: [
    { team: 'crawler', owner: 1, at: 'crawlerPad', units: [{ template: 'u2050.ForgeCrawler', count: 1 }] },
    { team: 'host', owner: 1, at: 'camp', units: [{ template: 'u2050.Ram', count: 6 }, { template: 'u2050.Levy', count: 10 }, { template: 'u2050.Breaker', count: 4 }] },
    { team: 'asmA', owner: 2, at: 'crewYard', units: [{ template: 'u2050.Assembler', count: 1 }] },
    { team: 'escortA', owner: 2, at: 'crewYard', units: [{ template: 'u2050.Ripper', count: scaled(9, 11, 14) }, { template: 'u2050.Phalanx', count: scaled(3, 4, 5) }] },
    { team: 'asmB', owner: 2, at: 'crewYard', units: [{ template: 'u2050.Assembler', count: 1 }] },
    { team: 'escortB', owner: 2, at: 'crewYard', units: [{ template: 'u2050.Ripper', count: scaled(9, 11, 14) }, { template: 'u2050.Phalanx', count: scaled(3, 4, 5) }] },
  ],
  teams: [],
  objects: STATIONS.flatMap(relayObjects),
  timers: STATIONS.map((s) => ({ id: s.timer, shown: true })),
  objectives: [
    { id: 'cut', kind: 'primary', start: 'active' },
    { id: 'scout', kind: 'optional', start: 'hidden' },
  ],
  triggers: [
    {
      id: 'won',
      when: [gone('asmA'), gone('asmB')],
      do: [{ type: 'objective', id: 'cut', state: 'complete' }, say('won'), { type: 'end', result: 'win' }],
    },
    {
      id: 'lostCrawler',
      when: [gone('crawler')],
      do: [say('lostCrawler'), { type: 'end', result: 'lose' }],
    },
    {
      id: 'open',
      when: [{ type: 'time', atLeast: 1 }],
      do: [say('intro'), ...['asmA', 'escortA', 'asmB', 'escortB'].map((t) => order(t, 'northFactory'))],
    },
    {
      id: 'pull',
      when: [{ type: 'time', atLeast: 15 }],
      do: [{ type: 'objective', id: 'scout', state: 'active' }, say('pull')],
    },
    {
      id: 'scouted',
      when: [{ type: 'objective', id: 'scout', is: 'active' }, { type: 'areaHas', area: 'overpass', player: 1, count: 1 }],
      do: [{ type: 'objective', id: 'scout', state: 'complete' }, say('scouted')],
    },
    ...legs(),
    {
      id: 'westDown',
      // said only while the other Assembler lives: the line speaks of the half still out
      when: [gone('asmA'), { type: 'not', of: gone('asmB') }],
      do: [say('westDown')],
    },
    {
      id: 'southDown',
      when: [gone('asmB'), { type: 'not', of: gone('asmA') }],
      do: [say('southDown')],
    },
  ],
};

/** The JSON of the repo's mission files: the document with every array of objects one entry to a line. */
function format(v: unknown, pad = ''): string {
  if (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'object' && x !== null && !Array.isArray(x))) {
    return `[\n${v.map((x) => `${pad}  ${JSON.stringify(x)}`).join(',\n')}\n${pad}]`;
  }
  if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
    const keys = Object.keys(v as Json);
    return `{\n${keys.map((k) => `${pad}  ${JSON.stringify(k)}: ${format((v as Json)[k], `${pad}  `)}`).join(',\n')}\n${pad}}`;
  }
  return JSON.stringify(v);
}

/** The path check (plan risk M1: Ashgrove's overpass bridges are `placeholder.overpass.*`): the sim's own A* from the crew yard through every station, and from the Crawler's start to each. A leg that does not path is reported, never edited around. */
async function checkLegs(): Promise<boolean> {
  const { compile, decodeFolder } = await import('@threat-command/mapkit');
  const { createPathProbe, fromMapPack } = await import('@threat-command/sim');
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = 'content/maps/core/ashgrove';
  const files: Record<string, Uint8Array> = {};
  for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(`${dir}/${f}`));
  const folder = await decodeFolder(files);
  const palette = JSON.parse(readFileSync(`content/maps/palettes/${folder.doc.meta.requires.palette}.json`, 'utf8'));
  const c = await compile(folder, { palette });
  const probe = createPathProbe(fromMapPack({ map: c.map, heights: c.heights, cliffs: c.cliffs, roads: c.roads }));
  const pt = (id: string): { x: number; y: number } => {
    if (id === 'crewYard') return { x: 4000, y: 800 };
    if (id === 'camp') return { x: 800, y: 4000 };
    const s = STATIONS.find((x) => x.id === id) as Station;
    return { x: s.at[0], y: s.at[1] };
  };
  const legs: [string, string][] = [['crewYard', 'northFactory'], ['northFactory', 'overpass'], ['overpass', 'westTower'], ['westTower', 'westEnd'], ['overpass', 'southFactory'], ['southFactory', 'southEnd'], ['camp', 'overpass'], ['camp', 'westTower'], ['camp', 'southFactory']];
  let ok = true;
  for (const [a, b] of legs) {
    const r = probe.search(pt(a), pt(b));
    process.stderr.write(`${a} -> ${b}: ${r.status}${r.status === 'found' ? `, ${Math.round(r.length)} long` : ''}\n`);
    if (r.status !== 'found') ok = false;
  }
  return ok;
}

if (process.argv[1]?.endsWith('theLine.ts')) {
  if (process.argv.includes('--check')) process.exit((await checkLegs()) ? 0 : 1);
  writeFileSync(OUT, `${format(doc)}\n`);
  process.stderr.write(`wrote ${OUT}; ${STATIONS.length} stations, ${doc.triggers.length} triggers\n`);
}
