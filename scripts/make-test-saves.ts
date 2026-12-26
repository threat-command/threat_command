// `npm run test-saves [-- <id> ...] [--check]`: makes the ten test saves (docs/qa/test-saves.md) into content/test-saves/, the manifest the game lists them from, and the doc's table.
// Each save is a 2050 game started in progress (the page's "Start at" choice run headless, scripts/testSaves/lib.ts). `--check` loads the committed files instead, by checkpoint and
// (with --replay) by replay, and exits 1 when one does not reach its saved hashes: the sign that the rules, the sim or the generator moved and the saves want regenerating.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gameClock, parseSave } from '@threat-command/client/save/format';
import { SPECS } from './testSaves/specs';
import { REPO, loadSave, makeSave } from './testSaves/lib';
import type { Made, SideFacts } from './testSaves/lib';

const DIR = join(REPO, 'content/test-saves');
const enc = new TextEncoder();

const fileOf = (id: string): string => join(DIR, `${id}.tcsave`);
const kb = (n: number): string => `${(n / 1024).toFixed(0)} KB`;

async function check(replay: boolean): Promise<number> {
  let bad = 0;
  for (const spec of SPECS) {
    const save = parseSave(JSON.parse(readFileSync(fileOf(spec.id), 'utf8')));
    for (const withState of replay ? [true, false] : [true]) {
      try {
        const { result, ms } = await loadSave(save, withState);
        const ok = result?.ok === true && result.hash === save.sim.hash && result.controllersHash === save.sim.controllersHash;
        console.log(`${ok ? 'ok  ' : 'FAIL'} ${spec.id} load ${ms} ms${result?.ok === true ? ` (${result.via})` : ` ${result?.ok === false ? result.message : 'no result'}`}`);
        if (!ok) bad++;
      } catch (e) { console.log(`FAIL ${spec.id}: ${e instanceof Error ? e.message : String(e)}`); bad++; }
    }
  }
  return bad;
}

function describe(f: SideFacts): string {
  return `${f.faction}${f.type === 'human' ? ' (you)' : ''}: ${f.structures} structures, ${f.units} units (${f.armed} armed), $${f.money.toLocaleString('en-US')}, rank ${f.rank}, ${f.sciences} sciences, ${f.upgrades} upgrades`;
}

function docOf(made: readonly Made[]): string {
  const sizeNames: Record<string, string> = { S: 'Small', M: 'Medium', L: 'Large', XL: 'Extra large' };
  const rows = made.map((m, i) => {
    const form = (m.save.start as unknown as { setup: { map: { form: { size: string; symmetry: string; water: string; roads: string; players: number; layout?: string } } } }).setup.map.form;
    const opponents = m.save.meta.players.slice(1).map((p) => `${p.faction.replace(/^u2050\.Faction/, '')} ${p.difficulty ?? ''}${p.team !== undefined ? ` (T${p.team})` : ''}`.trim()).join(', ');
    const team = m.save.meta.players[0]?.team;
    return `| ${i + 1} | \`${m.spec.id}\` | ${m.save.meta.players[0]?.faction.replace(/^u2050\.Faction/, '')}${team !== undefined ? ` (T${team})` : ''} | ${opponents} | ${sizeNames[form.size] ?? form.size}, ${form.symmetry}, layout ${form.layout ?? 'auto'}, water ${form.water}, roads ${form.roads} | ${gameClock(m.tick)} | ${kb(JSON.stringify(m.save).length)} |`;
  });
  const detail = made.map((m, i) => [
    `### ${i + 1}. ${m.spec.title}`,
    '',
    `- File: \`content/test-saves/${m.spec.id}.tcsave\` · map ${m.mapLabel} (\`${m.logicHash.slice(0, 12)}\`) · opening seed ${m.opening.seed}${m.wipes.length > 0 ? ` (seeds ${m.wipes.map((w) => w.seed).join(', ')} lost the person's side first)` : ''} · opening played in ${(m.ms / 1000).toFixed(1)} s on the machine that made it`,
    `- Look at: ${m.spec.focus}`,
    '- On the field at the save:',
    ...m.facts.map((f) => `  - ${describe(f)}${f.player === 1 ? `; structures: ${f.topStructures.join(', ')}; units: ${f.topUnits.join(', ')}` : ''}`),
    '',
  ].join('\n')).join('\n');
  return `# Test saves

Ten 2050 games started in progress, one file each in \`content/test-saves/\`, made by \`npm run test-saves\` (\`scripts/make-test-saves.ts\`, specs in \`scripts/testSaves/specs.ts\`). Each is the game the
skirmish setup's **Start at** choice makes: the match played headless with an AI on your side too, then handed to you at the saved game time (docs/decisions.md "Start in progress").
Made from 2050 content only; no Zero Hour data.

## Loading them

- **Main menu, or Esc in a game, then Load game**: the list ends with the **Test saves** (tag "Test save"), under your own saves. Pick one and Load.
- A load replays the opening to the saved minute ("Replaying the saved game" on the load screen): from about 5 s (Early, in Node on a quiet machine) to over a minute (Late, 4 players, in a busy browser). It reaches the saved world exactly in any build with the same sim and content, in Node and in Chrome 156 alike (all ten were replayed in both; the sim and the map generator use \`dmath\`, not the engine's \`Math.sin\` and friends, docs/decisions.md "Deterministic maths across engines"). A build that plays the game differently (a sim or rules change since the save was made) is refused with "This build plays the saved game differently: the world diverged by tick T" and nothing loads (regenerate them with \`npm run test-saves\` after a sim or rules change, \`--check\` shows which load).
- Works on the dev game (\`?dev-data=1\`) and on a served 2050 build (\`?game=2050\`) alike: the files are part of the game build.
- A test save is read-only in the list (no Rename or Delete). Load it, then save over it as your own copy if you want to keep your progress.

## The ten

| # | id | You | Against | Map | Game time | Size |
| --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

Players on one team are allies (T1, T2). Factions as human: Argent ${made.filter((m) => m.save.meta.players[0]?.faction.endsWith('Argent')).length}, Kiln ${made.filter((m) => m.save.meta.players[0]?.faction.endsWith('Kiln')).length}, Fray ${made.filter((m) => m.save.meta.players[0]?.faction.endsWith('Fray')).length}.
Difficulties: Easy, Medium and Hard. Stages: Early 5:00, Mid 12:00, Late 20:00.

## What is on the field

${detail}
## When they stop loading

A save names the rules (content hash), the sim build and the map generator it was made with. After a change to any of them a save is refused ("different game content") or replayed
(sim build changed) and may report "diverged". Run \`npm run test-saves\` to make them again (about ${Math.round(made.reduce((a, m) => a + m.ms, 0) / 1000)} s here), and \`npm run test-saves -- --check\` to see which load.
The test \`apps/game/tests/save/testSaves.test.ts\` loads every committed file and fails with the id of the one that does not.
The maker and the page build the sim setup's \`skirmish\` block with one function (\`rulesSkirmishOf\`, \`apps/game/src/sim/rulesSkirmish.ts\`), so a setting the page sends reaches the saves by construction; \`apps/game/tests/save/rulesSkirmish.test.ts\` holds the Easy/Hard handicap of both to hand-written values.
`;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes('--check')) { process.exit((await check(args.includes('--replay'))) === 0 ? 0 : 1); }
  const ids = args.filter((a) => !a.startsWith('--'));
  const specs = ids.length === 0 ? SPECS : SPECS.filter((s) => ids.includes(s.id));
  if (specs.length === 0) { console.error(`no spec matches ${ids.join(', ')}; ids: ${SPECS.map((s) => s.id).join(' ')}`); process.exit(2); }
  mkdirSync(DIR, { recursive: true });
  const made: Made[] = [];
  for (const spec of specs) {
    console.log(`${spec.id}: ${spec.minutes}:00 ...`);
    const m = await makeSave(spec, (s) => console.log(s));
    const text = JSON.stringify({ ...m.save, thumbnail: null });
    writeFileSync(fileOf(spec.id), text);
    console.log(`  ok: ${m.ms} ms, seed ${m.opening.seed}, ${kb(text.length)} (log ${m.save.sim.log.length} commands); ${m.facts.map((f) => `${f.faction} ${f.structures}s/${f.units}u`).join(' · ')}`);
    made.push(m);
  }
  if (specs.length < SPECS.length) { console.log('only some specs were made: the manifest and the doc were not rewritten'); return; }
  const index = {
    schema: 'gen.test-saves/0',
    saves: made.map((m) => ({ id: m.spec.id, file: `${m.spec.id}.tcsave`, meta: m.save.meta, bytes: enc.encode(JSON.stringify({ ...m.save, thumbnail: null })).length })),
  };
  writeFileSync(join(DIR, 'index.json'), `${JSON.stringify(index, null, 2)}\n`);
  const stale = readdirSync(DIR).filter((f) => f.endsWith('.tcsave') && !SPECS.some((s) => `${s.id}.tcsave` === f));
  if (stale.length > 0) console.log(`not in the specs any more (delete them): ${stale.join(' ')}`);
  mkdirSync(join(REPO, 'docs/qa'), { recursive: true });
  writeFileSync(join(REPO, 'docs/qa/test-saves.md'), docOf(made));
  console.log('wrote content/test-saves/index.json and docs/qa/test-saves.md');
}

void main();
