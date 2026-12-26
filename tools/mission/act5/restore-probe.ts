// Writes the shape of the three finale probes, packages/sim/scenarios/u2050/mission/restore-<side>-probe.json, from the committed mission (content/campaign/act5/restore.json, Easy):
// the person's side (idle), its two allies on the person's team, the Null Directive skirmish AI and the machine script player, each with its HQ at its start and the units and
// objects the mission places. Run to tick 2700 (1:30), past the first-minute pull. Without hashes; then, per file:
//   npm run scenario -- packages/sim/scenarios/u2050/mission/restore-<side>-probe.json --packs content/packs --record --map-refs packages/mapkit/cli/mapRefs.ts
// Run from the repo root: npx tsx tools/mission/act5/restore-probe.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { compileMission } from '../../../packages/packs/src/mission';
import type { CompiledMission, MissionDoc } from '../../../packages/packs/src/mission';

type Side = 'argent' | 'kiln' | 'fray';
/** Each side's general, as the headless test passes it. */
const GENERAL: Record<Side, string> = { argent: 'hardlight', kiln: 'ironclad', fray: 'ghost-cell' };
const SIDES: Side[] = ['argent', 'kiln', 'fray'];
/** Coldwater, the core map, with the logic hash the map compiler gives it (the scenario runner refuses a difference). */
const MAP = { ref: 'u2050.coldwater', logicHash: 'bbfc772554b02e5c3122af7bad9201d85210b8e27437506527bcfee239ee7840' };
const FACTION: Record<string, string> = { argent: 'u2050.FactionArgent', kiln: 'u2050.FactionKiln', fray: 'u2050.FactionFray', 'null-directive': 'u2050.FactionNullDirective' };
/** Each faction's headquarters (its command centre template). */
const HQ: Record<string, string> = { argent: 'u2050.CommandHub', kiln: 'u2050.CommandBunker', fray: 'u2050.Hideout', 'null-directive': 'u2050.Core' };
/** Coldwater's six starts, in start order (the map's player positions). */
const STARTS = [[3000, 800], [1094.7, 1900], [1094.7, 4100], [3000, 5200], [4905.3, 4100], [4905.3, 1900]] as const;
/** Player ids: the slot players in slot order, then the script player. */
const LETTERS = ['a', 'b', 'c', 'd', 'e'];

const doc = JSON.parse(readFileSync('content/campaign/act5/restore.json', 'utf8')) as MissionDoc;

/** The probe for one side: the players, HQs, placed units and objects the compiled mission gives it. */
function scenarioOf(side: Side): Record<string, unknown> {
  const m: CompiledMission = compileMission(doc, 'easy', GENERAL[side], side);
  // the slot players by letter, and the script player (slot 5 in the mission, `e`); allies share a team, enemies do not
  const letterOf = (slot: number): string => LETTERS[slot - 1] ?? 'e';
  const letterOfOwner = (owner: number): string => letterOf(owner);
  const everyone = m.players.map((p) => ({ id: letterOf(p.slot), team: p.team, p }));
  const players = everyone.map(({ id, team, p }) => ({
    id,
    faction: FACTION[p.faction] ?? p.faction,
    money: p.kind === 'script' ? 0 : 10000,
    ...(p.kind === 'ai' ? { type: 'computer', ai: { difficulty: p.level } } : {}),
    ...(p.kind === 'script' ? { type: 'computer' } : {}),
    allies: everyone.filter((q) => q.id !== id && q.team === team).map((q) => q.id),
    enemies: everyone.filter((q) => q.team !== team).map((q) => q.id),
  }));
  // each slot player's HQ at its start (the two allies, the person, and the Null Directive AI in slot 4)
  const hqs = m.players.filter((p) => p.kind !== 'script').map((p) => ({ ref: `hq${letterOf(p.slot)}`, template: HQ[p.faction] ?? HQ['null-directive'], owner: letterOf(p.slot), pos: STARTS[(p.start ?? 1) - 1], yawDeg: 0 }));
  // the mission's placed units: each group's count spread round its area's centre, inside the area
  const area = (id: string) => m.areas.find((a) => a.id === id) ?? { x: 0, y: 0, r: 0 };
  const units = m.units.flatMap((g) => {
    const a = area(g.at);
    const total = g.units.reduce((n, u) => n + u.count, 0);
    let i = 0;
    return g.units.flatMap((u) => Array.from({ length: u.count }, () => {
      const k = i++;
      const ang = (k / Math.max(1, total)) * 2 * Math.PI;
      const r = Math.min(a.r * 0.5, 60 + 20 * (k % 4));
      return { ref: `u${g.team}${k}`, template: u.template, owner: letterOfOwner(g.owner), pos: [Math.round(a.x + r * Math.cos(ang)), Math.round(a.y + r * Math.sin(ang))], yawDeg: 0 };
    }));
  });
  const placed = (m.objects ?? []).map((o, i) => ({ ref: `o${o.team}${i}`, template: o.template, owner: letterOfOwner(o.owner), pos: o.at, yawDeg: 0 }));
  return {
    schema: 'gen.scenario/6',
    id: `u2050.mission.restore-${side}-probe`,
    description: `Campaign mission F Restore (docs/plans/campaign-act4.md section 2): the committed finale (content/campaign/act5/restore.json, Easy) on Coldwater with the 2050 rules, picked side ${side} (a, slot 1, idle) with its HQ and the starting group the mission places; its two allies (b and c, team 1, Normal) with their HQs; the Null Directive skirmish AI (d, Easy, start 4) and the machine script player (e) with the feeds, the core and its guard. The shed-load and wave triggers run as the mission has them. Run to tick 2700 (1:30), past the first-minute pull.`,
    ruleset: { pack: 'u2050-rules', schema: '^6' },
    seed: 64,
    map: MAP,
    players,
    objects: [...hqs, ...units, ...placed],
    commands: [],
    run: { maxTicks: 2700 },
    expect: [
      // the first minute: intro (0:10), the side's open line (0:12), the feed pull (0:30) and the relay call (1:15); the camera is not moved
      { check: 'event', type: 'missionSay', count: 4 },
      { check: 'event', type: 'missionCamera', count: 0 },
      { check: 'event', type: 'gameOver', count: 0 },
    ],
    noRushTicks: (m.setup.noRushMinutes ?? 0) * 1800,
    mission: m,
  };
}

for (const side of SIDES) {
  const out = `packages/sim/scenarios/u2050/mission/restore-${side}-probe.json`;
  writeFileSync(out, `${JSON.stringify(scenarioOf(side), null, 2)}\n`);
  process.stderr.write(`wrote ${out}; compiled hash ${compileMission(doc, 'easy', GENERAL[side], side).hash}\n`);
}
