// FI-6 piece 1: content added to a 2050 AI plan is inert until it acts (.scratch/fi6-ai-architect.md section 1). An added step, an added team and an added build-list entry, none of which can act in the
// first three minutes, leave both controllers' commands and the object state exactly as they were. Real Argent plan, real 2050 rules, a small generated map.
// The controls below show that the test could fail: take away the derived offsets, or the pinned centre, and the same additions do change the match.
import { describe, expect, it } from 'vitest';
import type { World } from '@threat-command/sim';
import type { SkirmishAiDef } from '@threat-command/sim';
import { aiControllerOf, createReadonlyView, skirmishControllers } from '@threat-command/sim';
import { loadMap } from '../cli/balance/match';
import { setupAiMatch } from '../cli/mapAi';
import { U2050_FACTIONS } from '../cli/u2050Host';

const TICKS = 3 * 60 * 30;
const SEED = 1;

/** The plan with a step that waits for escalation 99, a team whose production condition waits for the same, and a build-list entry nothing asks for. */
function withAdditions(def: SkirmishAiDef): SkirmishAiDef {
  const never = { kind: 'counter', args: ['_ESCALATION', { cmp: 'ge' }, 99] };
  const at = def.scripts.findIndex((s) => s.name === 'Build Power') + 1; // early in the file, so every later script's position moves
  const step = { name: 'Build Inert Flight Deck', active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: false, delayTicks: 60, when: [[never]], then: [{ kind: 'buildBuilding', args: ['u2050.FlightDeck'] }], otherwise: [] };
  const condition = { name: 'Inert Team Condition', active: true, oneShot: false, difficulties: ['easy', 'normal', 'hard'], subroutine: true, delayTicks: 0, when: [[never]], then: [], otherwise: [] };
  const base = def.teams.find((t) => t.name.endsWith('Wave Heavy'))!;
  const team = { ...base, name: `${def.faction} Inert Team`, productionCondition: 'Inert Team Condition' };
  const entry = { template: 'u2050.FlightDeck', pos: { x: -100, y: -110 }, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false };
  return {
    ...def,
    scripts: [...def.scripts.slice(0, at), step, ...def.scripts.slice(at), condition] as SkirmishAiDef['scripts'],
    teams: [...def.teams, team] as SkirmishAiDef['teams'],
    buildList: [...def.buildList, entry],
  };
}

interface Trace { commands: string[]; hashes: string[]; objects: string; scripts: number; buildEntries: number }

/** Argent (player 1) against Kiln for three minutes; `edit` changes Argent's plan before its first tick. */
async function play(edit: (def: SkirmishAiDef) => SkirmishAiDef): Promise<Trace> {
  const c = await loadMap({ kind: 'gen', seed: 1, size: 'S' });
  const { world } = setupAiMatch(c, { game: '2050', seed: SEED, factions: [U2050_FACTIONS.Argent, U2050_FACTIONS.Kiln], difficulties: ['normal', 'normal'], cash: 10000 });
  const view = createReadonlyView(world);
  // Argent's controller again, from the edited plan (the compiled content is shared by every test, so the plan goes back at once)
  const plans = world.content.skirmishAi as Map<string, SkirmishAiDef>;
  const plan = plans.get(U2050_FACTIONS.Argent)!;
  plans.set(U2050_FACTIONS.Argent, edit(plan));
  world.removeController(1);
  try { world.addController(skirmishControllers(1, { difficulty: 'normal' }, world)!); } finally { plans.set(U2050_FACTIONS.Argent, plan); }
  const commands: string[] = [];
  for (const p of [1, 2]) {
    const ai = aiControllerOf(view, p)!;
    const original = ai.issue.bind(ai);
    ai.issue = (command) => { commands.push(`${world.tick}:${p}:${JSON.stringify(command)}`); original(command); };
  }
  const hashes: string[] = [];
  for (let t = 1; t <= TICKS; t++) {
    world.step();
    if (t % 300 === 0) hashes.push(`${t}:${(world.hash() >>> 0).toString(16)}`);
  }
  const ai1 = aiControllerOf(view, 1)!;
  return { commands, hashes, objects: objectState(world), scripts: ai1.def.scripts.length, buildEntries: ai1.base.entries.length };
}

/** The object state, from the world itself: id, owner, template, position and health of every object. */
function objectState(world: World): string {
  return world.objects().map((o) => `${o.id}:${o.owner}:${o.template.id}:${o.pos.x.toFixed(3)},${o.pos.y.toFixed(3)}:${o.slots.body?.health ?? 0}`).join('|');
}

describe('content added to a 2050 plan is inert until it acts (FI-6)', () => {
  it('an added step, team and build-list entry change nothing for three minutes: same commands, same hashes, same objects', async () => {
    const a = await play((d) => d);
    const b = await play(withAdditions);
    expect(b.scripts).toBe(a.scripts + 2); // the additions are really in the plan
    expect(b.buildEntries).toBe(a.buildEntries + 1);
    expect(a.commands.length).toBeGreaterThan(50); // (FI-8: 72 measured, was over 100) the match is a real one, so equal streams mean something
    expect(b.commands).toEqual(a.commands);
    expect(b.hashes).toEqual(a.hashes);
    expect(b.objects).toBe(a.objects);
  }, 120_000);

  it('control: the same additions DO change the match when the plan draws its offsets from the stream (no scriptOffsets)', async () => {
    const drawn = (d: SkirmishAiDef): SkirmishAiDef => { const { scriptOffsets: _s, ...rest } = d; return rest; };
    const a = await play(drawn);
    const b = await play((d) => withAdditions(drawn(d)));
    expect(b.commands).not.toEqual(a.commands);
  }, 120_000);

  it('control: the same additions DO change the match when the base centre is the mean of the entries (no pinned centre)', async () => {
    const free = (d: SkirmishAiDef): SkirmishAiDef => { const { center: _c, radius: _r, ...rest } = d; return rest; };
    const a = await play(free);
    const b = await play((d) => withAdditions(free(d)));
    expect(b.commands).not.toEqual(a.commands);
  }, 120_000);
});
