// `npm run balance -- duels [options]` (docs/tools/balance.md "Unit duels"): every buildable 2050 combat unit against the others in equal-cost duels, independent of what the skirmish AI builds.
// Options: --factions Argent,Kiln,Fray,NullDirective --units Sabre,Ram --budget 3000 --seeds N --seconds 180 --jobs N --out <dir> --same-faction --upgrades Name,... --sizes Unit=N,... --no-check --stock (the old sizing: floor(budget / cost), money only)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { playDuel } from './balance/duel';
import { aggregateDuels, duelConsole, duelFingerprint, duelReport, parseDuelOptions, planDuels, selectRoster } from './balance/duels';
import { runDuels } from './balance/duelRun';

export async function duelsMain(argv: readonly string[]): Promise<void> {
  let o;
  try { o = parseDuelOptions(argv); } catch (e) { console.error(`${(e as Error).message}\nusage: npm run balance -- duels [--factions Argent,Kiln,Fray,NullDirective] [--units Sabre,Ram] [--budget 3000] [--seeds N] [--seconds 180] [--jobs N] [--out dir] [--same-faction] [--upgrades Name,...] [--sizes Unit=N,...] [--no-check] [--stock]`); process.exit(2); }
  let roster;
  try { roster = selectRoster(o); } catch (e) { console.error((e as Error).message); process.exit(2); }
  const specs = planDuels(roster, o);
  if (specs.length === 0) { console.error('the options name no duels (need two units of different factions, or --same-faction)'); process.exit(2); }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = resolve(o.out ?? join('.scratch', 'balance', `duels-${stamp}`));
  mkdirSync(out, { recursive: true });
  console.log(`${specs.length} duels of ${roster.length} units, ${o.jobs} job(s), writing to ${out}`);
  const t0 = Date.now();
  let lastShown = 0;
  const results = await runDuels(specs, o.jobs, (done, total) => { if (done - lastShown >= Math.max(200, Math.floor(total / 10)) || done === total) { lastShown = done; console.log(`[${done}/${total}]`); } });
  const wall = (Date.now() - t0) / 1000;
  const agg = aggregateDuels(results, roster, o.budget, o.stock ? 'stock' : 'corrected');
  writeFileSync(join(out, 'options.json'), `${JSON.stringify(o, null, 2)}\n`);
  writeFileSync(join(out, 'duel-results.json'), `${JSON.stringify(results)}\n`);
  writeFileSync(join(out, 'duels.json'), `${JSON.stringify(agg, null, 2)}\n`);
  writeFileSync(join(out, 'report.md'), duelReport(agg, o, stamp, wall));
  console.log(`\n${duelConsole(agg)}`);
  console.log(`\n${results.length} duels in ${wall.toFixed(0)} s wall (${((wall / results.length) * 1000).toFixed(0)} ms per duel with ${o.jobs} job(s)); report: ${join(out, 'report.md')}`);
  if (o.check) {
    const first = results[Math.floor(results.length / 2)]!;
    const again = playDuel(first.spec);
    if (duelFingerprint(again) !== duelFingerprint(first)) { console.error(`DETERMINISM FAILURE: ${first.id} played twice gave different results`); process.exit(1); }
    console.log(`determinism check: ${first.id} replayed to the identical result (state hash ${first.stateHash})`);
  }
  process.exit(0);
}
