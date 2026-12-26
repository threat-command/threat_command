// `npm run balance -- [options]` (docs/tools/balance.md): many fast headless 2050 games, the computer against itself, faction against faction, reported as numbers.
// Options: --pairings all|Argent-Kiln,... --difficulty easy|normal|hard --sides easy:normal --starts both|as-listed --mapseeds 1,2,3 --mapsize S|M --maps <core slugs>
//          --seeds N | --simseeds 1,2 --minutes 30 --jobs 2 --out <dir> --gate --no-rush <minutes> --cash N --modes Faction=mode --generals Faction=key|all --classic first|second --doctrine all|<features> --spotlight <template,...> --no-check
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { aggregate, fingerprint } from './balance/aggregate';
import { playMatch } from './balance/match';
import { parseOptions, planMatches } from './balance/plan';
import { generalConsole, generalEnvOf, generalReport } from './balance/generalReport';
import { consoleTable, markdownReport } from './balance/report';
import { rosterInfoOf, rosterIndexOf, rosterUseReport } from './balance/rosterUse';
import { runMatches, u2050Roster } from './balance/run';

async function main(): Promise<void> {
  // `npm run balance -- duels ...`: the unit duels (balanceDuels.ts), not the AI-vs-AI matches below
  if (process.argv[2] === 'duels') { const { duelsMain } = await import('./balanceDuels'); return duelsMain(process.argv.slice(3)); }
  // `npm run balance -- compare <run> <run>`: two runs of the AI table, rates, differences, standard errors and verdicts (balance/compare.ts)
  if (process.argv[2] === 'compare') { const { compareMain } = await import('./balance/compare'); return compareMain(process.argv.slice(3)); }
  let o;
  try { o = parseOptions(process.argv.slice(2)); } catch (e) { console.error(`${(e as Error).message}\nusage: npm run balance -- [--pairings all|Argent-Kiln,...] [--difficulty normal] [--sides easy:normal] [--starts both|as-listed] [--mapseeds 1,2,3 --mapsize S|M] [--maps slug,...] [--seeds N|--simseeds 1,2] [--minutes 30] [--jobs 2] [--out dir] [--no-rush minutes] [--cash N] [--modes defensive|aggressive|none|NullDirective=aggressive] [--generals Argent=skyward|all] [--spotlight u2050.Pyre] [--no-check] [--gate]`); process.exit(2); }
  if (o.classic.length > 0 && o.pairings.some(([a, b]) => a !== b)) console.warn('warning: --classic on a cross pairing: RU7 counts only games where both sides are the same faction, so those games add nothing to the RU7 table (use a mirror, e.g. --pairings Argent-Argent)');
  const specs = planMatches(o);
  if (specs.length === 0) { console.error('the options name no matches'); process.exit(2); }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = resolve(o.out ?? join('.scratch', 'balance', stamp));
  mkdirSync(out, { recursive: true });
  console.log(`${specs.length} matches, ${o.jobs} job(s), writing to ${out}`);
  const t0 = Date.now();
  const results = await runMatches(specs, o.jobs, (r, done, total) => console.log(`[${done}/${total}] ${r.id}: ${r.outcome.winner === null ? 'draw' : `start ${r.outcome.winner} (${r.spec.factions[r.outcome.winner - 1]}) by ${r.outcome.how}`} at ${Math.floor(r.seconds / 60)}:${String(Math.round(r.seconds % 60)).padStart(2, '0')}`));
  const wallSeconds = (Date.now() - t0) / 1000;
  const agg = aggregate({ results, roster: u2050Roster(), spotlight: o.spotlight });
  const use = rosterUseReport(results, rosterInfoOf(rosterIndexOf()));
  const generals = generalReport(results, generalEnvOf(rosterInfoOf(rosterIndexOf())));
  writeFileSync(join(out, 'generals.json'), `${JSON.stringify(generals, null, 2)}\n`);
  writeFileSync(join(out, 'rosteruse.json'), `${JSON.stringify(use, null, 2)}\n`);
  writeFileSync(join(out, 'options.json'), `${JSON.stringify(o, null, 2)}\n`);
  writeFileSync(join(out, 'matches.json'), `${JSON.stringify(results)}\n`);
  writeFileSync(join(out, 'aggregate.json'), `${JSON.stringify(agg, null, 2)}\n`);
  writeFileSync(join(out, 'report.md'), markdownReport(agg, o, results, stamp, use, generals));
  console.log(`\n${consoleTable(agg, use)}`);
  if (o.generalSets !== undefined) console.log(`\n${generalConsole(generals)}`);
  if (agg.flags.length > 0) { console.log('\nflags:'); for (const f of agg.flags) console.log(`  ${f.kind}: ${f.subject}: ${f.measured}`); }
  console.log(`\n${results.length} matches in ${wallSeconds.toFixed(0)} s wall (${(wallSeconds / results.length).toFixed(1)} s per match with ${o.jobs} job(s)); report: ${join(out, 'report.md')}`);
  if (o.check) {
    // determinism: the first match played again in this process must give the same result bit for bit
    const first = results[0]!;
    const again = await playMatch(first.spec);
    if (fingerprint(again) !== fingerprint(first)) { console.error(`DETERMINISM FAILURE: ${first.id} played twice gave different results; reproduce with: ${first.command}`); process.exit(1); }
    console.log(`determinism check: ${first.id} replayed to the identical result (state hash ${first.stateHash})`);
  }
  process.exit(0);
}

void main();
