// Every compass word in a mission's words names where the place shows on the radar (a tester on Landfall: the briefing said the pits were north-west and north-east, and the radar
// and the camera showed them at the bottom; they scouted the wrong pit). The radar is north-up: world +y is drawn upward (`worldToMini`), and the camera's default view looks
// along +y. Each word below is pinned to the mission's own area, start or map object, run through the radar's own transform; a compass word in a card with no entry here fails,
// so a new line can't name a direction nobody checked.
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { layoutOf, worldToMini } from '@threat-command/client/ui/minimapModel';
import { mapInfoOf, missionFiles, REPO } from '../../../../tools/content/lib/missions';

/** A compass word, with "due" when the text says due east (then the other axis must be small too). */
const DIR = '(?:due )?(?:north|south|east|west)(?:-(?:east|west)|ern|wards?)?';
const ANY = new RegExp(`\\b(?:north|south|east|west)(?:-(?:east|west)|ern|wards?)?\\b`, 'gi');

/**
 * One direction the text gives: `find` is a phrase of the card with `{dir}` where the compass word stands; `to` is where it points and `from` where it is seen from (the map's
 * centre unless named). A place is `area:<id>` (a mission area's centre), `start:<slot>` (that slot's start on the map) or `objects:<template>` (every map object of it).
 */
interface Claim { card: string; find: string; to: string; from?: string }

const CLAIMS: Record<string, Claim[]> = {
  landfall: [
    { card: 'landfall.brief', find: 'seized the {dir} pit', to: 'start:2' },
    { card: 'landfall.brief', find: 'land in the {dir} pit', to: 'area:landing' },
    { card: 'landfall.objective.hold', find: 'walking {dir} down the haul road', to: 'area:haulYard', from: 'area:kilnGate' },
    { card: 'landfall.objective.break', find: 'pit is {dir}, across the haul yard', to: 'start:2', from: 'area:landing' },
    { card: 'landfall.say.intro', find: 'haul road {dir} of the pit', to: 'area:haulYard', from: 'area:landing' },
    { card: 'landfall.say.break', find: 'pit is {dir}', to: 'start:2', from: 'area:landing' },
  ],
  ford: [
    { card: 'ford.brief', find: 'massing on the {dir} bank', to: 'area:kilnBank', from: 'area:fordMid' },
    { card: 'ford.brief', find: 'garrison at the {dir} ford', to: 'area:westFord', from: 'area:fordMid' },
    { card: 'ford.objective.hold', find: 'at the {dir} ford', to: 'area:westFord', from: 'area:fordMid' },
    { card: 'ford.objective.outpost', find: 'at the {dir} ford', to: 'area:westFord', from: 'area:fordMid' },
    { card: 'ford.timer.relief', find: 'on the {dir} road', to: 'area:westRoad' },
    { card: 'ford.say.relief', find: 'on the {dir} road', to: 'area:westRoad' },
    { card: 'ford.objective.hold', find: 'dry fords, {dir} and', to: 'area:seFord', from: 'area:fordMid' },
    { card: 'ford.objective.hold', find: 'and {dir}, in waves', to: 'area:nwFord', from: 'area:fordMid' },
    { card: 'ford.say.wave', find: 'at the {dir} ford', to: 'area:seFord', from: 'area:fordMid' },
    { card: 'ford.say.waveNorth', find: 'at the {dir} ford', to: 'area:nwFord', from: 'area:fordMid' },
    { card: 'ford.say.waveSouth', find: 'at the {dir} ford', to: 'area:seFord', from: 'area:fordMid' },
  ],
  'pine-recon': [
    { card: 'pine-recon.objective.markA', find: '{dir} junction', to: 'area:batA' },
    { card: 'pine-recon.objective.markB', find: '{dir} junction', to: 'area:batB' },
    { card: 'pine-recon.objective.markB', find: 'clearing in the {dir}', to: 'area:fall' },
    { card: 'pine-recon.objective.markC', find: '{dir} road', to: 'area:batC' },
    { card: 'pine-recon.objective.markC', find: 'clearing in the {dir}', to: 'area:fall' },
    { card: 'pine-recon.timer.uplinkA', find: '{dir} junction', to: 'area:batA' },
    { card: 'pine-recon.timer.uplinkB', find: '{dir} junction', to: 'area:batB' },
    { card: 'pine-recon.timer.uplinkC', find: '{dir} road', to: 'area:batC' },
    { card: 'pine-recon.timer.uplinkFB', find: '{dir} uplink', to: 'area:fall' },
    { card: 'pine-recon.timer.uplinkFB', find: '{dir} clearing', to: 'area:fall' },
    { card: 'pine-recon.timer.uplinkFC', find: '{dir} uplink', to: 'area:fall' },
    { card: 'pine-recon.timer.uplinkFC', find: '{dir} clearing', to: 'area:fall' },
    // the road the two quarry cannons stand over; the west road is the one up past the west junction
    { card: 'pine-recon.say.intro', find: 'the {dir} road runs under', to: 'objects:u2050.obj.MisfireCannon' },
    { card: 'pine-recon.say.intro', find: 'take the {dir} road', to: 'area:batA' },
    { card: 'pine-recon.say.markedA', find: '{dir} junction', to: 'area:batA' },
    { card: 'pine-recon.say.markedB', find: '{dir} junction', to: 'area:batB' },
    { card: 'pine-recon.say.markedC', find: '{dir} road', to: 'area:batC' },
    { card: 'pine-recon.say.moving', find: 'the {dir} clearing', to: 'area:fall' },
  ],
  'five-fingers': [
    { card: 'five-fingers.say.yard', find: 'at the {dir} yard', to: 'area:finger1' },
  ],
  'turbine-hall': [],// 2.4's words name no compass direction
  'burned-out': [], // 2.3's words name no compass direction: the pockets are Marl Pit and Millrace Flat
  'contagion': [
    { card: 'contagion.say.waves', find: 'up the {dir} valley', to: 'area:westMouth' },
    { card: 'contagion.say.meridian', find: 'traced to the {dir} valley', to: 'area:cell' },
    { card: 'contagion.objective.core', find: 'at the {dir} end of the map', to: 'area:coreGuard' },
    { card: 'contagion.say.coreMarked', find: 'at the {dir} end of the map', to: 'area:coreGuard' },
  ],
  'dark-harbour': [
    { card: 'dark-harbour.brief', find: 'relay in the far {dir}', to: 'area:relaySite' },
    { card: 'dark-harbour.objective.hold', find: 'crossing the {dir} and', to: 'area:dykeWest' },
    { card: 'dark-harbour.objective.hold', find: 'and {dir} dykes', to: 'area:dykeEast' },
    { card: 'dark-harbour.objective.break', find: 'site is in the far {dir}', to: 'area:relaySite' },
    { card: 'dark-harbour.say.power', find: 'came from the {dir}', to: 'area:relaySite' },
  ],
  'rail-ghosts': [
    { card: 'rail-ghosts.brief', find: 'between the {dir} line and', to: 'area:eTower' },
    { card: 'rail-ghosts.brief', find: 'and the {dir} line,', to: 'area:wTower' },
    { card: 'rail-ghosts.brief', find: 'runs {dir} to the roundhouse', to: 'area:round', from: 'area:drop' },
    { card: 'rail-ghosts.say.intro', find: 'takes the {dir} line', to: 'area:eTower' },
    { card: 'rail-ghosts.say.alarme', find: 'on the {dir} line', to: 'area:eTower' },
    { card: 'rail-ghosts.say.alarmw', find: 'on the {dir} line', to: 'area:wTower' },
  ],
  lift: [
    { card: 'lift.brief', find: 'wait on the {dir} quay', to: 'area:quay' },
    { card: 'lift.brief', find: 'leaves the {dir} harbour', to: 'area:harbour' },
    { card: 'lift.brief', find: 'roads lead {dir}', to: 'area:harbour', from: 'area:quay' },
    { card: 'lift.say.relays', find: "headland's {dir} corner", to: 'area:relay', from: 'area:headland' },
    { card: 'lift.say.landingSoon', find: 'on the {dir} shore', to: 'area:shore' },
  ],
  // Act 3: seeded empty (U0); each mission unit replaces only its own line below
  // 3.1: the woken pit is the one in the south-west corner of the map
  redcut: [
    { card: 'redcut.timer.wake', find: 'in the {dir} pit', to: 'area:pitGate' },
    { card: 'redcut.say.warn', find: 'at the {dir} pit', to: 'area:pitGate' },
    { card: 'redcut.say.wake', find: 'departed the {dir} pit', to: 'area:pitGate' },
    { card: 'redcut.say.raid', find: 'from the {dir}, off', to: 'area:pitGate', from: 'area:works' },
    { card: 'redcut.say.raidTwo', find: 'from the {dir} again', to: 'area:pitGate', from: 'area:works' },
    { card: 'redcut.say.baseAttack', find: 'from the {dir}, out', to: 'area:baseRoad', from: 'area:works' },
  ],
  // 3.2: the mid crossings are west and east of the map's centre
  'iron-tide': [
    { card: 'iron-tide.say.intro', find: 'crossing to the {dir},', to: 'area:crossC23' },
    { card: 'iron-tide.say.intro', find: 'one to the {dir}.', to: 'area:crossC56' },
    { card: 'iron-tide.objective.cross23', find: 'on the {dir} line', to: 'area:crossC23' },
    { card: 'iron-tide.objective.cross56', find: 'on the {dir} line', to: 'area:crossC56' },
  ],
  // 3.3
  'the-line': [
    { card: 'the-line.brief', find: 'goes {dir} toward the Drone Tower', to: 'area:westTower', from: 'area:overpass' },
    { card: 'the-line.brief', find: 'the other {dir} toward the War Factory', to: 'area:southFactory', from: 'area:overpass' },
    { card: 'the-line.say.street', find: 'The {dir} half', to: 'area:southFactory', from: 'area:overpass' },
  ],
  // 3.4: each rebuild timer's card places its ruin by the radar's compass from the substation yard
  firebreak: [
    { card: 'firebreak.timer.rebuild1', find: 'the block {dir} of the substation', to: 'area:ruin1', from: 'area:yard' },
    { card: 'firebreak.timer.rebuild2', find: 'the block {dir} of the substation', to: 'area:ruin2', from: 'area:yard' },
    { card: 'firebreak.timer.rebuild3', find: 'the block {dir} of the substation', to: 'area:ruin3', from: 'area:yard' },
    { card: 'firebreak.timer.rebuild4', find: 'the block {dir} of the substation', to: 'area:ruin4', from: 'area:yard' },
    { card: 'firebreak.timer.rebuild5', find: 'the block {dir} of the substation', to: 'area:ruin5', from: 'area:yard' },
    { card: 'firebreak.timer.rebuild6', find: 'the block {dir} of the substation', to: 'area:ruin6', from: 'area:yard' },
  ],
  // 3.5: the cores are on the east rim, the ring is south of the machine base, the strikes come from the north-west canyon
  'deep-bore': [
    { card: 'deep-bore.brief', find: 'three cores on the {dir} rim', to: 'area:hubLook' },
    { card: 'deep-bore.objective.hub', find: 'cores on the {dir} rim', to: 'area:hubLook' },
    { card: 'deep-bore.objective.find', find: 'the ring {dir} of the machine base', to: 'area:hubLook', from: 'start:2' },
    { card: 'deep-bore.say.intro', find: 'cores on the {dir} rim', to: 'area:hubLook' },
    { card: 'deep-bore.say.pull', find: 'the ring {dir} of their base', to: 'area:hubLook', from: 'start:2' },
    { card: 'deep-bore.say.warn', find: 'from the {dir} canyon', to: 'area:canyonSW' },
    { card: 'deep-bore.say.warnLate', find: 'from the {dir} canyon', to: 'area:canyonSW' },
  ],
  // Act 4 (docs/plans/campaign-act4.md): seeded empty; each mission's unit fills its own block, and the mission lands with it
  // 4.1: the hamlet is south-west of the map's centre on the radar (world +y is up, and its y is small); the hollow is the start-1 pocket east of it
  boot: [
    { card: 'boot.brief', find: 'at the {dir} hamlet', to: 'area:hamlet' },
    { card: 'boot.brief', find: 'The hollow to the {dir} has', to: 'area:hollow', from: 'area:hamlet' },
    { card: 'boot.objective.hollow', find: 'the hollow, {dir} of the hamlet', to: 'area:hollow', from: 'area:hamlet' },
    { card: 'boot.say.intro', find: 'Hollowmere {dir},', to: 'area:hamlet' },
    { card: 'boot.say.pull', find: 'the hollow {dir} of the hamlet', to: 'area:hollow', from: 'area:hamlet' },
    { card: 'boot.say.varga', find: 'the {dir} hamlet.', to: 'area:hamlet' },
  ],
  // 4.2
  // no card of 4.2 names a compass direction (the rings are named by what stands beside them)
  audit: [],
  // 4.3: the north-west crossing is at Argent's door (north of the map centre), the south-east one at Kiln's (south-east of it)
  lien: [
    { card: 'lien.brief', find: 'the {dir} crossing at Argent', to: 'area:lienA' },
    { card: 'lien.brief', find: 'the {dir} crossing at Kiln', to: 'area:lienK' },
    { card: 'lien.objective.lienA', find: 'Call the {dir} lien', to: 'area:lienA' },
    { card: 'lien.objective.lienA', find: 'Hold the {dir} crossing', to: 'area:lienA' },
    { card: 'lien.objective.lienK', find: 'Call the {dir} lien', to: 'area:lienK' },
    { card: 'lien.objective.lienK', find: 'Hold the {dir} crossing', to: 'area:lienK' },
    { card: 'lien.timer.holdA', find: 'Holding {dir}', to: 'area:lienA' },
    { card: 'lien.timer.holdA', find: 'inside the {dir} crossing', to: 'area:lienA' },
    { card: 'lien.timer.holdK', find: 'Holding {dir}', to: 'area:lienK' },
    { card: 'lien.timer.holdK', find: 'inside the {dir} crossing', to: 'area:lienK' },
    { card: 'lien.say.intro', find: 'the {dir} crossing at Argent', to: 'area:lienA' },
    { card: 'lien.say.intro', find: 'and the {dir} crossing at Kiln', to: 'area:lienK' },
    { card: 'lien.say.varga', find: 'The lamps at the {dir} crossing', to: 'area:lienK' },
    { card: 'lien.say.calledA', find: 'FAULT 0x2F: {dir} lien held', to: 'area:lienA' },
    { card: 'lien.say.calledK', find: 'FAULT 0x3A: {dir} lien held', to: 'area:lienK' },
    { card: 'lien.say.answerKiln', find: 'the {dir} lien is logged', to: 'area:lienA' },
    { card: 'lien.say.answerArgent', find: 'the {dir} lien is logged', to: 'area:lienK' },
  ],
  // 4.4: the base is in the north-west head (start 3) and the Hub's head is south-east (start 6); the Mesh ring sits in the south-east head
  blackout: [
    { card: 'blackout.brief', find: 'Ours is in the {dir} head', to: 'start:1' },
    { card: 'blackout.brief', find: "Argent's Command Hub is in the {dir} head", to: 'start:2' },
    { card: 'blackout.say.intro', find: "Mesh ring is at the {dir} head", to: 'area:ring' },
    { card: 'blackout.say.ring', find: 'The Mesh ring at the {dir} head', to: 'area:ring' },
  ],
  // 4.5
  'hold-the-load': [],
  // F
  restore: [
    { card: 'restore.brief.argent', find: 'One feed is in the {dir}', to: 'area:feedW' },
    { card: 'restore.brief.argent', find: 'the other in the {dir}', to: 'area:feedE' },
    { card: 'restore.brief.argent', find: 'the {dir} dam', to: 'area:core' },
    { card: 'restore.brief.kiln', find: 'One feed is in the {dir}', to: 'area:feedW' },
    { card: 'restore.brief.kiln', find: 'the other in the {dir}', to: 'area:feedE' },
    { card: 'restore.brief.kiln', find: 'the {dir} dam', to: 'area:core' },
    { card: 'restore.brief.fray', find: 'One feed is in the {dir}', to: 'area:feedW' },
    { card: 'restore.brief.fray', find: 'the other in the {dir}', to: 'area:feedE' },
    { card: 'restore.brief.fray', find: 'the {dir} dam', to: 'area:core' },
    { card: 'restore.debrief.win.argent', find: 'at the {dir} dam', to: 'area:core' },
    { card: 'restore.objective.restore', find: 'the core at the {dir} dam', to: 'area:core' },
    { card: 'restore.say.intro', find: 'one core at the {dir} dam', to: 'area:core' },
  ],
};

interface Mission {
  id: string; words: string; map: { core: string }; players: { slot: number; start?: number }[];
  areas?: { id: string; circle: [number, number, number]; name?: string }[];
  marks?: { at: string | [number, number]; name?: string }[];
}
type Pt = { x: number; y: number };

/** The cards of a words file: id to everything under its `## <id>` line (kicker, title and text). */
function cards(id: string): Map<string, string> {
  const text = readFileSync(join(REPO, 'content/campaign/words', `${id}.md`), 'utf8');
  const out = new Map<string, string>();
  for (const block of text.split(/^(?=## \S+$)/m).filter((b) => b.startsWith('## '))) {
    const nl = block.indexOf('\n');
    out.set(block.slice(3, nl).trim(), block.slice(nl + 1));
  }
  return out;
}

/** The world points a place names, in this mission on its map. */
function placeOf(name: string, m: Mission, starts: readonly Pt[], centre: Pt): Pt[] {
  if (name === 'centre') return [centre];
  const [kind, key] = name.split(/:(.*)/s) as [string, string];
  if (kind === 'area') {
    const a = m.areas?.find((x) => x.id === key);
    if (a === undefined) throw new Error(`${m.id}: no area "${key}"`);
    return [{ x: a.circle[0], y: a.circle[1] }];
  }
  if (kind === 'start') {
    const s = m.players.find((p) => p.slot === Number(key))?.start;
    const at = s === undefined ? undefined : starts[s - 1];
    if (at === undefined) throw new Error(`${m.id}: slot ${key} has no start`);
    return [at];
  }
  if (kind === 'objects') {
    const doc = JSON.parse(readFileSync(join(REPO, 'content/maps/core', m.map.core, 'map.json'), 'utf8')) as { objects: { template?: string; pos?: [number, number] }[] };
    const pts = doc.objects.filter((o) => o.template === key && o.pos !== undefined).map((o) => ({ x: (o.pos as [number, number])[0], y: (o.pos as [number, number])[1] }));
    if (pts.length === 0) throw new Error(`${m.id}: no map object "${key}" on ${m.map.core}`);
    return pts;
  }
  throw new Error(`unknown place ${name}`);
}

/** The two axes a compass word names, as on screen: up is north, right is east. */
function axes(word: string): { up: -1 | 0 | 1; right: -1 | 0 | 1; due: boolean } {
  const w = word.toLowerCase();
  const due = w.startsWith('due ');
  const up = /north/.test(w) ? 1 : /south/.test(w) ? -1 : 0;
  const right = /east/.test(w) ? 1 : /west/.test(w) ? -1 : 0;
  return { up, right, due };
}

const ACT3_SEEDED = ['redcut', 'iron-tide', 'the-line', 'firebreak', 'deep-bore'];
const ACT4_SEEDED = ['boot', 'audit', 'lien', 'blackout', 'hold-the-load', 'restore'];
const missions = missionFiles(REPO).map((f) => JSON.parse(readFileSync(f, 'utf8')) as Mission);

describe('compass words match the radar', () => {
  it('every committed mission has its compass words listed here (a new mission adds its entry, even an empty one)', () => {
    // Acts 3 and 4's entries are seeded before their missions land: a key may lack a mission only if it is one of those
    const keys = Object.keys(CLAIMS).filter((k) => !(ACT3_SEEDED.includes(k) || ACT4_SEEDED.includes(k)) || missions.some((m) => m.id === k));
    expect(missions.map((m) => m.id).sort()).toEqual(keys.sort());
    expect(missions.map((m) => basename(m.words)).sort()).toEqual(keys.sort());
  });

  for (const m of missions) {
    it(`${m.id}: each direction its words give is where the place shows on the radar, and no compass word goes unchecked`, async () => {
      const info = await mapInfoOf(m.map.core);
      const world = { width: info.bounds.maxX - info.bounds.minX, height: info.bounds.maxY - info.bounds.minY };
      // the radar's own transform, into a 1000-pixel square: a direction holds when the place is at least 5% of the radar away along each axis the word names
      const layout = layoutOf(world, { w: 1000, h: 1000 });
      const screen = (p: Pt): Pt => worldToMini(layout, p.x, p.y);
      const slack = 0.05 * Math.min(layout.w, layout.h);
      const centre = { x: info.bounds.minX + world.width / 2, y: info.bounds.minY + world.height / 2 };
      const starts = info.startPositions ?? [];
      const words = cards(m.words);
      const wrong: string[] = [];
      const covered = new Map<string, Set<number>>();

      for (const c of CLAIMS[m.id] ?? []) {
        const text = words.get(c.card);
        if (text === undefined) { wrong.push(`${c.card}: no such card`); continue; }
        const [pre, post] = c.find.split('{dir}') as [string, string];
        const re = new RegExp(`${esc(pre)}(${DIR})${esc(post)}`, 'gi');
        const hits = [...text.matchAll(re)];
        if (hits.length === 0) { wrong.push(`${c.card}: no "${c.find}" in the text`); continue; }
        const from = screen(placeOf(c.from ?? 'centre', m, starts, centre)[0] as Pt);
        for (const hit of hits) {
          const word = hit[1] as string;
          const at = (hit.index ?? 0) + pre.length + (/^due /i.test(word) ? 4 : 0);
          (covered.get(c.card) ?? covered.set(c.card, new Set()).get(c.card))?.add(at);
          const { up, right, due } = axes(word);
          for (const to of placeOf(c.to, m, starts, centre).map(screen)) {
            const north = from.y - to.y; // screen y grows downward
            const east = to.x - from.x;
            const shown = `${north > slack ? 'north' : north < -slack ? 'south' : ''}${east > slack ? (north > slack || north < -slack ? '-east' : 'east') : east < -slack ? (north > slack || north < -slack ? '-west' : 'west') : ''}` || 'on top of it';
            const ok = (up === 0 || up * north > slack) && (right === 0 || right * east > slack) && (!due || (up === 0 ? Math.abs(north) < 0.25 * Math.abs(east) : Math.abs(east) < 0.25 * Math.abs(north)));
            if (!ok) wrong.push(`${c.card}: "${hit[0]}" but ${c.to} shows ${shown} of ${c.from ?? 'the map centre'} on the radar`);
          }
        }
      }

      // every compass word in a card must be one a claim above checked
      for (const [card, text] of words) {
        for (const hit of text.matchAll(ANY)) {
          if (!covered.get(card)?.has(hit.index ?? -1)) wrong.push(`${card}: "${hit[0]}" has no entry in CLAIMS`);
        }
      }
      expect(wrong).toEqual([]);
    });
  }

  it('a ring named for a side of the map stands on that side ("North end", "SW block"), whatever its area is called in the file', async () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const m of missions) {
      const { bounds: b } = await mapInfoOf(m.map.core);
      const slack = 0.05 * Math.min(b.maxX - b.minX, b.maxY - b.minY);
      const rings = [...(m.areas ?? []).map((a) => ({ name: a.name, at: [a.circle[0], a.circle[1]] })), ...(m.marks ?? []).map((k) => ({ name: k.name, at: placeOfMark(k.at, m) }))];
      for (const { name, at } of rings) {
        const word = /^(?:(?:north|south)(?:-(?:east|west))?|east|west|[NS][EW]?|[EW])(?= )/i.exec(name ?? '')?.[0];
        if (word === undefined) continue;
        checked++;
        const long = /^[NSEW]{1,2}$/.test(word) ? word.replace(/N/, 'north').replace(/S/, 'south').replace(/E/, 'east').replace(/W/, 'west') : word;
        const { up, right } = axes(long);
        const north = (at[1] as number) - (b.minY + b.maxY) / 2;
        const east = (at[0] as number) - (b.minX + b.maxX) / 2;
        if ((up !== 0 && up * north <= slack) || (right !== 0 && right * east <= slack)) wrong.push(`${m.id}: "${name}" is ${Math.round(north)} north and ${Math.round(east)} east of the map's centre`);
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(20);
  });
});

const placeOfMark = (at: string | [number, number], m: Mission): [number, number] => {
  if (typeof at !== 'string') return at;
  const c = m.areas?.find((a) => a.id === at)?.circle;
  if (c === undefined) throw new Error(`${m.id}: no area "${at}"`);
  return [c[0], c[1]];
};

function esc(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
