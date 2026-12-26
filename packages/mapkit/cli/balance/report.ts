// The balance report: the readable Markdown file and the short console table.
import { fmtRate } from './aggregate';
import type { Aggregate, TemplateStats } from './aggregate';
import { TICKS_PER_SECOND } from './match';
import type { MatchResult } from './match';
import type { BalanceOptions } from './plan';
import { DRY_MINUTES, POST_STASH_MINUTES, SOURCE_REASONS } from './income';
import { STALL_FROM } from './record';
import type { SideRecord } from './record';
import type { GateResult, RosterUseReport } from './rosterUse';
import { generalSection } from './generalReport';
import type { GeneralReport } from './generalReport';

const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;
const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const num = (x: number | null, d = 2): string => (x === null ? 'n/a' : x.toFixed(d));

export function consoleTable(a: Aggregate, use?: RosterUseReport): string {
  const rows = [['pairing', 'games', 'A wins', 'B wins', 'draws', 'A win rate (95% Wilson)', 'timeouts', 'median length'], ...a.pairings.map((p) => [p.label, String(p.games), String(p.aWins), String(p.bWins), String(p.draws), fmtRate(p.aRate), String(p.timeouts), mmss(p.medianSeconds)])];
  const w = rows[0]!.map((_, c) => Math.max(...rows.map((r) => (r[c] as string).length)));
  const lines = rows.map((r) => r.map((cell, c) => cell.padEnd(w[c] as number)).join('  '));
  lines.splice(1, 0, w.map((n) => '-'.repeat(n)).join('  '));
  const f = a.factions.map((x) => `${x.faction} ${fmtRate(x.rate)}`).join('   ');
  const eco = a.economy.map((e) => `${e.faction} ${Math.round(e.supplyPerMinute)}/min, ${e.stalledSides}/${e.sides} stalled, ${e.stallMinutes} stall min`).join('   ');
  return [...lines, '', `economy (cross pairings): ${eco || 'none'}`, `factions (cross pairings, equal difficulty): ${f || 'none'}`, `${a.matches} matches, mean ${mmss(a.meanSeconds)}, median ${mmss(a.medianSeconds)}, ${a.timeouts} timeouts (${pct(a.timeoutShare)}), ${a.flags.length} flag(s)`, ...(use === undefined ? [] : [`roster use (RU1..RU6, + pass, - fail, ? n/a): ${use.factions.map((f) => `${f.faction} ${[f.ru1, f.ru2, f.ru3, f.ru4, f.ru5, f.ru6].map((g) => (g.pass === null ? '?' : g.pass ? '+' : '-')).join('')}`).join('   ')}`])].join('\n');
}

function unitRow(t: TemplateStats): string {
  return `| ${t.template} | ${t.faction} | ${t.cost} | ${t.builtPerGame.toFixed(1)} | ${num(t.valueKilledPerCost)} | ${num(t.damagePerCost)} | ${pct(t.damageShare)} | ${num(t.deathsPerCreated)} | ${t.rank ?? 'n/a'} |`;
}
const UNIT_HEAD = '| template | faction | cost | built/game | value killed per cost | damage per cost | share of faction damage | deaths per object | rank |\n|---|---|---|---|---|---|---|---|---|';

const gateCell = (g: GateResult): string => `${g.pass === null ? 'n/a' : g.pass ? 'PASS' : 'FAIL'}: ${g.measured.replace(/\|/g, '/')}`;

/** The roster-use section: RU1 to RU6 per faction with pass or fail, the rows behind RU2 and RU4, and RU7 when a side played the hand-written plan. */
export function rosterUseSection(u: RosterUseReport): string[] {
  const L: string[] = ['', '## Roster use (RU1 to RU6)', '', `Counted from sim events per side (docs/tools/balance.md, "Roster use"); gates from docs/plans/2050-ai-roster.md. A gate with nothing to measure in this run reads n/a, never PASS.${u.classicSides > 0 ? ` ${u.classicSides} side(s) played the hand-written plan and are not counted here.` : ''}`, ''];
  L.push('| gate | ' + u.factions.map((f) => `${f.faction} (${f.sides} sides)`).join(' | ') + ' |', '|---|' + u.factions.map(() => '---').join('|') + '|');
  const rows: [string, (f: RosterUseReport['factions'][number]) => GateResult][] = [['RU1 built', (f) => f.ru1], ['RU2 abilities', (f) => f.ru2], ['RU3 answers', (f) => f.ru3], ['RU4 powers', (f) => f.ru4], ['RU5 purchases', (f) => f.ru5], ['RU6 garrison and transport', (f) => f.ru6]];
  for (const [name, pick] of rows) L.push(`| ${name} | ${u.factions.map((f) => gateCell(pick(f))).join(' | ')} |`);
  L.push('', `Passing: ${u.factions.map((f) => `${f.faction} ${rows.filter(([, pick]) => pick(f).pass === true).length}/6`).join(', ')}.`);
  for (const f of u.factions) {
    if (f.abilities.length > 0) {
      L.push('', `### ${f.faction}: RU2 abilities`, '', '| unit | sides that held it 2 unit-minutes | sides that used its ability | result |', '|---|---|---|---|');
      for (const a of f.abilities) L.push(`| ${a.template} | ${a.heldSides} | ${a.usedSides} | ${a.pass === null ? 'n/a' : a.pass ? 'PASS' : 'FAIL'} |`);
    }
    if (f.powers.length > 0) {
      L.push('', `### ${f.faction}: RU4 powers`, '', '| power | sides that had it | sides ready 2 min | of those, fired | median use of reload | result |', '|---|---|---|---|---|---|');
      for (const p of f.powers) L.push(`| ${p.power} | ${p.ownedSides} | ${p.qualifiedSides} | ${p.firedSides} | ${p.medianUse === null ? 'n/a' : `${(p.medianUse * 100).toFixed(0)}%`} | ${p.pass === null ? 'n/a' : p.pass ? 'PASS' : 'FAIL'} |`);
    }
  }
  if (u.planDuels.length > 0) {
    L.push('', '## RU7: the doctrine side against the hand-written plan', '', 'Wins of the side that is not `classic`, over all games (a draw is not a win); the gate wants at least 60% with the Wilson lower bound above 50%.', '', '| faction | games | doctrine wins | hand-written wins | draws | doctrine win rate (95% Wilson) | result |', '|---|---|---|---|---|---|---|');
    for (const d of u.planDuels) L.push(`| ${d.faction} | ${d.games} | ${d.doctrineWins} | ${d.classicWins} | ${d.draws} | ${fmtRate(d.rate)} | ${d.pass ? 'PASS' : 'FAIL'} |`);
  }
  return L;
}

const medianOf = (xs: readonly number[]): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};
const numOrDash = (x: number | null, d = 0): string => (x === null ? '-' : x.toFixed(d));
/** A game time as m:ss, seconds rounded down (so 29:59.7 reads 29:59, not 29:60). */
const clock = (ticks: number): string => { const s = Math.floor(ticks / TICKS_PER_SECOND); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const armyAt = (s: SideRecord, minute: number): number | null => s.minutes.find((m) => m.minute === minute)?.army ?? null;
const sizeBucket = (n: number): '1' | '2' | '3-5' | '6+' => (n <= 1 ? '1' : n === 2 ? '2' : n <= 5 ? '3-5' : '6+');

/** The timed-out games by pairing: who had what army, how the AI's waves went, and where each side stood at the time limit (FI-8 A3). Pure text over the results. */
export function endgameSection(results: readonly MatchResult[]): string[] {
  const L: string[] = ['', '## Endgame: games that reached the time limit', '',
    'Only games the victory rule did not end. Army = cost of the side\'s live units at the end of minute 10, 20 and 30. Waves = the attack orders the AI gave the side (attackMove, followPath with attack, hunt, attackArea, attackObject, attackPosition), grouped when 5 seconds or less apart; size = distinct units ordered in it. Last hit = the last tick the side damaged an enemy structure. Standing = victory structures and army at the end. Value killed decides the timeout (docs/tools/balance.md).', ''];
  const timeouts = results.filter((r) => !r.ended);
  if (timeouts.length === 0) return [...L, 'No game reached the time limit.', ''];
  const groups = new Map<string, MatchResult[]>();
  for (const r of timeouts) {
    const f = [...r.spec.factions].sort();
    const key = f[0] === f[1] ? `${f[0]} mirror` : `${f[0]} v ${f[1]}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(r);
  }
  for (const [key, rs] of [...groups.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))) {
    L.push(`### ${key}: ${rs.length} timed-out game${rs.length === 1 ? '' : 's'}`, '');
    const factions = [...new Set(rs.flatMap((r) => r.spec.factions))].sort();
    L.push('| faction | sides | army at 10 min | at 20 min | at 30 min | waves per side | waves by size: 1 / 2 / 3-5 / 6+ | biggest wave (median) | sides that never hit a structure | last structure hit (median) | victory structures at end (median) | army at end (median) |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const f of factions) {
      const sides: SideRecord[] = rs.flatMap((r) => r.recording.sides.filter((_, i) => r.spec.factions[i] === f));
      const waves = sides.flatMap((s) => s.waves);
      const bucket: Record<string, number> = { '1': 0, '2': 0, '3-5': 0, '6+': 0 };
      for (const w of waves) { const k = sizeBucket(w.size); bucket[k] = (bucket[k] ?? 0) + 1; }
      const hits = sides.flatMap((s) => (s.lastStructureHitTick === null ? [] : [s.lastStructureHitTick / TICKS_PER_SECOND / 60]));
      const at = (m: number): string => numOrDash(medianOf(sides.flatMap((s) => (armyAt(s, m) === null ? [] : [armyAt(s, m) as number]))));
      L.push(`| ${f} | ${sides.length} | ${at(10)} | ${at(20)} | ${at(30)} | ${(waves.length / Math.max(1, sides.length)).toFixed(1)} | ${bucket['1']} / ${bucket['2']} / ${bucket['3-5']} / ${bucket['6+']} | ${numOrDash(medianOf(sides.map((s) => s.waves.reduce((n, w) => Math.max(n, w.size), 0))))} | ${sides.length - hits.length} of ${sides.length} | ${hits.length === 0 ? 'never' : `minute ${numOrDash(medianOf(hits), 1)}`} | ${numOrDash(medianOf(sides.flatMap((s) => (s.standing === null ? [] : [s.standing.victoryStructures]))))} | ${numOrDash(medianOf(sides.flatMap((s) => (s.standing === null ? [] : [s.standing.army]))))} |`);
    }
    L.push('', '| game | side | army at 10 | at 20 | at 30 | waves | biggest wave | last structure hit | victory structures at end | army at end | value killed | outcome |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const r of rs) {
      r.recording.sides.forEach((s, i) => {
        const biggest = s.waves.reduce((n, w) => Math.max(n, w.size), 0);
        const hit = s.lastStructureHitTick === null ? 'never' : clock(s.lastStructureHitTick);
        const outcome = r.outcome.winner === null ? 'draw' : r.outcome.winner === i + 1 ? 'value lead' : 'value deficit';
        L.push(`| ${r.id} | start ${i + 1} ${r.spec.factions[i]} | ${numOrDash(armyAt(s, 10))} | ${numOrDash(armyAt(s, 20))} | ${numOrDash(armyAt(s, 30))} | ${s.waves.length} | ${biggest} | ${hit} | ${numOrDash(s.standing?.victoryStructures ?? null)} | ${numOrDash(s.standing?.army ?? null)} | ${Math.round(s.valueKilled)} | ${outcome} |`);
      });
    }
    L.push('');
  }
  return L;
}

const whole = (x: number | null): string => (x === null ? '-' : String(Math.round(x)));
const reasonCells = (rows: readonly Record<string, number>[], reasons: readonly string[]): string[][] => rows.map((r) => reasons.map((k) => whole(r[k] ?? 0)));

/** Income per minute by reason, and the income after each side's in-reach stock ran out (docs/plans/2050-long-term-income.md §5). Cross-faction games only, as the economy table. */
function afterTable(rows: Aggregate['afterStash'], what: string): string[] {
  const post = [...new Set(rows.flatMap((f) => Object.keys(f.perMinute)))].sort();
  const row = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`;
  const pcells = reasonCells(rows.map((f) => f.perMinute), post);
  return [
    row(['faction', 'sides', what, 'median minute', 'with a window', 'median income per minute', 'median supply', 'median besides supply', 'sides paying besides supply', ...post.map((k) => `mean ${k}`)]), `|${'---|'.repeat(9 + post.length)}`,
    ...rows.map((f, i) => row([f.faction, String(f.sides), String(f.emptied), f.medianOutMinute === null ? '-' : String(f.medianOutMinute), String(f.withWindow), whole(f.medianTotal), whole(f.medianSupply), whole(f.medianOther), `${f.payingSides} of ${f.withWindow}`, ...(pcells[i] as string[])])),
  ];
}

export function incomeSection(a: Aggregate): string[] {
  const L: string[] = ['', '## Income per minute by reason', '', 'Mean money per game minute over every sampled minute of each faction\'s sides in cross-faction games, by the reason the sim gives the money change (`supply` is deliveries; the rest is every other source).', ''];
  if (a.income.length === 0) return [...L, 'No cross-faction game.'];
  const reasons = [...new Set(a.income.flatMap((f) => Object.keys(f.perMinute)))].sort();
  const row = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`;
  const rule = (n: number): string => `|${'---|'.repeat(n)}`;
  L.push(row(['faction', 'sides', 'minutes', 'all reasons', ...reasons]), rule(4 + reasons.length));
  const cells = reasonCells(a.income.map((f) => f.perMinute), reasons);
  a.income.forEach((f, i) => L.push(row([f.faction, String(f.sides), String(f.minutes), whole(f.total), ...(cells[i] as string[])])));
  L.push('', '## Income after the stash runs out', '', `The minute a side's in-reach stock reached 0: a minute (from minute ${STALL_FROM}) at whose end the side had a supply centre and no stocked warehouse (one it is not at war with) within a harvester's scan distance of any of its centres, after an earlier minute that had one. The window is the ${POST_STASH_MINUTES} minutes after it (fewer when the game ended first). Medians are over the sides with a window; "paying" = a window with any money besides supply. An AI harvester's scan distance spans a small map, so a contested dock left in the middle keeps this from firing; the next table does not depend on stock.`, '');
  L.push(...afterTable(a.afterStash, 'stock ran out'));
  L.push('', '## Income after the supply stops', '', `The minute a side delivered supply for the last time, when it delivered nothing in the ${DRY_MINUTES} or more sampled minutes after it: the stock may be out, or the harvesters dead and not replaced (see \`stock\` and \`stockLeft\` in the minute samples of \`matches.json\`). The window is the ${POST_STASH_MINUTES} minutes after it (fewer when the game ended first); medians and "paying" as above.`, '');
  L.push(...afterTable(a.afterSupplyStop, 'supply stopped'));
  L.push('', '## Source income after the home stock runs out', '', `The §5.4 figure (tuning plan step 0). The home stock runs out in the first minute (from minute ${STALL_FROM}) at whose end the side has a supply centre and no stocked warehouse within a harvester's own scan distance (not the AI's doubled one) of any centre, after a minute that had one. The window is the ${POST_STASH_MINUTES} minutes after it (fewer when the game ended first), counted only for a side that still holds a victory structure at the end of its game, and only the source's own money (${SOURCE_REASONS.join(' and ')}), not \`ai\`, \`refund\` or supply. Medians are over the sides with a window; "paying" = a window with any source money.`, '');
  const hrow = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`;
  L.push(hrow(['faction', 'sides', 'home stock ran out', 'median minute', 'standing, with a window', 'median source per minute', 'sides paying', ...SOURCE_REASONS.map((k) => `mean ${k}`)]), `|${'---|'.repeat(7 + SOURCE_REASONS.length)}`);
  for (const f of a.afterHomeOut) L.push(hrow([f.faction, String(f.sides), String(f.emptied), f.medianOutMinute === null ? '-' : String(f.medianOutMinute), String(f.withWindow), whole(f.medianSource), `${f.paying} of ${f.withWindow}`, ...SOURCE_REASONS.map((k) => whole(f.perMinute[k] ?? 0))]));
  return L;
}

export function markdownReport(a: Aggregate, o: BalanceOptions, results: readonly MatchResult[], stamp: string, use?: RosterUseReport, generals?: GeneralReport): string {
  const L: string[] = [];
  L.push(`# Balance report ${stamp}`, '');
  L.push(`${a.matches} matches (${a.decided} with a winner), mean length ${mmss(a.meanSeconds)}, median ${mmss(a.medianSeconds)}, ${a.timeouts} that never ended (${pct(a.timeoutShare)}).`);
  L.push('', `Options: pairings ${o.pairings.map((p) => p.join('-')).join(', ')}; difficulty ${o.sides[0]}:${o.sides[1]}; starts ${o.starts}; maps ${[...o.mapSizes.flatMap((z) => o.mapSeeds.map((s) => `gen-${z}-${s}`)), ...o.maps].join(', ')}${o.resources === undefined ? '' : `; resources ${o.resources}`}${o.expansions === undefined ? '' : `; expansions ${o.expansions}`}; sim seeds ${o.simSeeds.join(', ')}; limit ${o.minutes} min; no-rush ${o.noRushMinutes} min; cash ${o.cash ?? 'game default'}; modes ${Object.entries(o.modes).map(([f, m]) => `${f}=${m}`).join(', ') || 'none'}; hand-written plan ${o.classic.join(', ') || 'none'}; doctrine features ${o.doctrine.join(', ') || 'as compiled'}.`);
  L.push('', 'The AI plays both sides, so every number is "what the computer does with this faction", not what a person could do. A weak AI plan for one faction reads as that faction being weak (see docs/tools/balance.md).', '');

  L.push('## Flags', '');
  if (a.flags.length === 0) L.push('None.'); else for (const f of a.flags) L.push(`- **${f.kind}** ${f.subject}: ${f.measured}`);

  L.push('', '## Win rate per pairing', '', 'A is the first-listed side (alphabetical by faction, then difficulty; in a mirror, the player on start 1). Rate = A wins / games with a winner; 95% Wilson interval.', '');
  L.push('| pairing | games | A | B | draws | A win rate | start 1 win rate | timeouts | mean | median |', '|---|---|---|---|---|---|---|---|---|---|');
  for (const p of a.pairings) L.push(`| ${p.label} | ${p.games} | ${p.aWins} | ${p.bWins} | ${p.draws} | ${fmtRate(p.aRate)} | ${fmtRate(p.start1Rate)} | ${p.timeouts} | ${mmss(p.meanSeconds)} | ${mmss(p.medianSeconds)} |`);

  L.push('', '## Win rate per faction', '', 'Over cross-faction games where both sides had the same difficulty.', '');
  L.push('| faction | games | wins | losses | draws | win rate | mean length |', '|---|---|---|---|---|---|---|');
  for (const f of a.factions) L.push(`| ${f.faction} | ${f.games} | ${f.wins} | ${f.losses} | ${f.draws} | ${fmtRate(f.rate)} | ${mmss(f.meanSeconds)} |`);
  if (a.ladder.length > 0) {
    L.push('', '## AI difficulty ladder', '', '| stronger | weaker | stronger side wins |', '|---|---|---|');
    for (const l of a.ladder) L.push(`| ${l.stronger} | ${l.weaker} | ${fmtRate(l.rate)} |`);
  }

  if (a.spotlight.length > 0) {
    L.push('', '## Spotlight', '');
    for (const s of a.spotlight) {
      if (s.stats === null) { L.push(`- **${s.template}**: never appeared in any game.`); continue; }
      const t = s.stats;
      L.push(`- **${s.template}** (${t.faction}, cost ${t.cost}): built ${t.builtPerGame.toFixed(2)} per game (in ${t.gamesBuilt} of ${t.factionGames} ${t.faction} games), damage per cost ${num(t.damagePerCost)}, value killed per cost ${num(t.valueKilledPerCost)}, ${pct(t.damageShare)} of ${t.faction}'s damage (${pct(t.damageShareAll)} of all), rank ${t.rank ?? 'n/a'} of ${s.totalUnits} units, ${t.deaths} died (${num(t.deathsPerCreated)} per object); killed most by ${t.killedBy.length === 0 ? 'nothing recorded' : t.killedBy.map((k) => `${k.template} (${k.kills})`).join(', ')}.${s.flagged ? ' **STANDS OUT.**' : ''}`);
    }
  }

  L.push('', '## Units by value killed per cost', '', `Units with at least 5 objects over the run, ${a.rankedUnits} ranked. Value killed per cost = the cost of the enemy objects it killed / (its cost x objects fielded).`);
  const ranked = a.templates.filter((t) => t.rank !== null).sort((x, y) => (x.rank as number) - (y.rank as number));
  for (const faction of [...new Set(a.templates.map((t) => t.faction))].sort()) {
    const mine = ranked.filter((t) => t.faction === faction && t.cls === 'unit');
    L.push('', `### ${faction}`, '', `Top ${Math.min(5, mine.length)}:`, '', UNIT_HEAD);
    for (const t of mine.slice(0, 5)) L.push(unitRow(t));
    const bottom = mine.slice(-5).reverse().filter((t) => !mine.slice(0, 5).includes(t));
    if (bottom.length > 0) { L.push('', `Bottom ${bottom.length}:`, '', UNIT_HEAD); for (const t of bottom) L.push(unitRow(t)); }
  }
  L.push('', '## Never built', '');
  if (a.neverBuilt.length === 0) L.push('No roster was supplied.');
  for (const n of a.neverBuilt) L.push(`- **${n.faction}**: ${n.templates.length === 0 ? 'every buildable unit and structure was built at least once' : n.templates.join(', ')}`);

  L.push('', '## Economy and tempo per faction (mean per side per game)', '', '| faction | first attack | supply earned | all income | money spent | units built | structures built | upgrades | sciences | rank | powers fired | brown-out events |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const t of a.timing) L.push(`| ${t.faction} | ${t.meanFirstAttackSeconds === null ? 'never' : mmss(t.meanFirstAttackSeconds)} | ${Math.round(t.meanMoneyEarned)} | ${Math.round(t.meanIncome)} | ${Math.round(t.meanSpent)} | ${t.meanUnitsBuilt.toFixed(1)} | ${t.meanStructuresBuilt.toFixed(1)} | ${t.meanUpgrades.toFixed(1)} | ${t.meanSciences.toFixed(1)} | ${t.meanRank.toFixed(2)} | ${t.meanPowers.toFixed(1)} | ${t.meanBrownOuts.toFixed(1)} |`);

  L.push('', '## Economy and power signals per faction', '', 'Over each faction\'s sides in cross-faction games. A minute is sampled at its end; "active" means a supply centre and a harvester stood (from minute 2: minute 1 is the first trip) (free spawns count), "earning" adds a warehouse with stock within the harvester\'s reach. A stall minute is an earning minute with no delivery. Stalled side = no delivery in at least 25% of its active minutes. Idle bank = minutes 2 to 8 with under 10 excess power and over 1,000 banked.', '');
  L.push('| faction | sides | supply per minute | stalled sides | stall minutes (of earning) | sides with a stall minute | harvesters mean / max | brown-out entries per game | time browned out | at tier 3 | idle bank | value killed per lost | win rate |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const e of a.economy) L.push(`| ${e.faction} | ${e.sides} | ${Math.round(e.supplyPerMinute)} | ${e.stalledSides} of ${e.sides} | ${e.stallMinutes} of ${e.earningMinutes} | ${e.sidesWithStallMinute} | ${e.harvestersMean.toFixed(2)} / ${e.harvestersMax} | ${e.brownOutEntries.toFixed(1)} | ${pct(e.brownOutShare)} | ${pct(e.brownOutTier3Share)} | ${pct(e.idleBankShare)} | ${num(e.killRatio)} | ${fmtRate(e.winRate)} |`);

  L.push(...incomeSection(a));

  if (use !== undefined) L.push(...rosterUseSection(use));
  if (generals !== undefined && (o.generalSets !== undefined || generals.coverage.some((c) => c.general !== 'standard'))) L.push(...generalSection(generals));

  L.push('', '## Every template', '', 'Units and structures, per faction, over the whole run.', '', '| template | faction | kind | cost | built/game | damage | kills | value killed | deaths | value lost | damage per cost | killed most by |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const t of a.templates) L.push(`| ${t.template} | ${t.faction} | ${t.cls} | ${t.cost} | ${t.builtPerGame.toFixed(1)} | ${Math.round(t.damageDealt)} | ${t.kills} | ${t.valueKilled} | ${t.deaths} | ${t.valueLost} | ${num(t.damagePerCost)} | ${t.killedBy.map((k) => `${k.template} ${k.kills}`).join(', ')} |`);

  L.push('', '## Biggest damage / kill pairs', '', '| attacker > victim | kills | damage |', '|---|---|---|');
  for (const [k, c] of Object.entries(a.matrix).sort((x, y) => y[1].damage - x[1].damage).slice(0, 25)) L.push(`| ${k.replace('>', ' > ')} | ${c.kills} | ${Math.round(c.damage)} |`);
  L.push('', 'The full matrix is in `aggregate.json`; each match is in `matches.json` with the command that plays it again.', '');

  L.push(...endgameSection(results));

  L.push('## Matches', '', '| id | winner | how | length | command |', '|---|---|---|---|---|');
  for (const r of results) L.push(`| ${r.id} | ${r.outcome.winner === null ? 'draw' : `start ${r.outcome.winner} (${r.spec.factions[r.outcome.winner - 1]})`} | ${r.outcome.how} | ${mmss(r.seconds)} | \`${r.command}\` |`);
  L.push('');
  return L.join('\n');
}
