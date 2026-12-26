// `npm run balance` options and the list of matches they name. Pure: no sim, no files.
import { DOCTRINE_FEATURES } from '@threat-command/sim';
import type { DoctrineFeature } from '@threat-command/sim';
import type { AiDifficulty } from '../mapAi';
import { U2050_FACTION_NAMES } from '../u2050Host';
import type { U2050FactionName } from '../u2050Host';
import { STANDARD, generalKeyOf, generalsOf, hasGenerals, parseGeneralSets, parseVersus } from './generals';
import type { GeneralSet, VersusSet } from './generals';
import type { MapRef, MatchSpec, ResourceLevel } from './match';

export interface BalanceOptions {
  /** Each entry is the faction on start 1 and the faction on start 2 (before the swap). */
  pairings: [U2050FactionName, U2050FactionName][];
  /** The difficulty of the first-listed and second-listed faction of every pairing; it travels with the faction when the starts swap. */
  sides: [AiDifficulty, AiDifficulty];
  /** `both`: every pairing is played from both start positions; `as-listed`: only the order given. */
  starts: 'both' | 'as-listed';
  mapSeeds: number[];
  /** Each generated seed is played at each of these sizes. */
  mapSizes: ('S' | 'M')[];
  maps: string[];
  /** The generator's resource level for every generated map (`low` empties the stashes sooner); absent: the generator's default. Core maps are not affected. */
  resources?: ResourceLevel;
  /** The generator's expansion count per generated map (0..4); absent: the generator's default. */
  expansions?: number;
  simSeeds: number[];
  minutes: number;
  noRushMinutes: number;
  cash?: number;
  /** A skirmish mode per faction (`NullDirective=aggressive`): every side that plays the faction owns the mode's upgrade from tick 0. Default: every faction Defensive, the 2050 lobby's
   * default (`content/games/2050.json`, first mode); `--modes aggressive` gives every faction one mode; `--modes none` (empty) is the no-mode game no lobby can set up. A faction that has
   * generals (Argent) never has a mode: it takes a general (`generalSets`), Standard by default, as a lobby slot does. */
  modes: Partial<Record<U2050FactionName, string>>;
  /** `--generals`: the sets of matches to play, each naming the general every side of a faction plays (`Argent=skyward`; a faction not named plays Standard). Several sets are several runs of
   * the whole pairing list (`--generals all`: Standard, then each general). Absent without the option: every side with generals plays Standard, as before. */
  generalSets?: GeneralSet[];
  /** `--versus Argent=skyward:standard`: the mixed mirror, one side of the faction on one general and the other on another (Standard included), played in the faction's own mirror pairing from both
   * starts (the general travels with the side). Each entry is a set of matches of its own; without `--generals` the plain run is not added. The printed command of a mixed-mirror match is
   * `--generals 1:Argent=skyward,2:Argent=standard`, which parses to the same entry. */
  versus?: VersusSet[];
  /** The first-listed and/or second-listed faction of every pairing plays the hand-written plan alone (RU7); it travels with the faction when the starts swap. */
  classic: ('first' | 'second')[];
  /** Doctrine features switched on for every side that is not `classic`; empty: the compiled plans decide. */
  doctrine: DoctrineFeature[];
  jobs: number;
  out?: string;
  spotlight: string[];
  check: boolean;
}

/** The gate set's map seeds (`--gate`). */
export const GATE_MAP_SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const DIFFS: readonly string[] = ['easy', 'normal', 'hard'];
const MODES: readonly string[] = ['aggressive', 'defensive'];
/** The mode the 2050 lobby gives every slot unless the person changes it (`content/games/2050.json`: the first mode is the default). */
const DEFAULT_MODE = 'defensive';
const isFaction = (s: string): s is U2050FactionName => (U2050_FACTION_NAMES as string[]).includes(s);

export function allPairings(): [U2050FactionName, U2050FactionName][] {
  const n = U2050_FACTION_NAMES;
  const out: [U2050FactionName, U2050FactionName][] = [];
  for (let i = 0; i < n.length; i++) for (let j = i; j < n.length; j++) out.push([n[i] as U2050FactionName, n[j] as U2050FactionName]);
  // cross pairings first, then the mirrors
  return [...out.filter(([a, b]) => a !== b), ...out.filter(([a, b]) => a === b)];
}

function ints(v: string, what: string): number[] {
  const xs = v.split(',').map((s) => s.trim()).filter((s) => s !== '').map(Number);
  if (xs.length === 0 || xs.some((x) => !Number.isInteger(x) || x < 0)) throw new Error(`--${what} wants a comma list of whole numbers, got "${v}"`);
  return xs;
}

export function parseOptions(argv: readonly string[]): BalanceOptions {
  const opt = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) throw new Error(`unexpected argument "${a}"`);
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) opt.set(key, ''); else { opt.set(key, next); i++; }
  }
  const known = new Set(['pairings', 'difficulty', 'sides', 'starts', 'mapseeds', 'mapsize', 'maps', 'seeds', 'simseeds', 'minutes', 'jobs', 'out', 'no-rush', 'cash', 'spotlight', 'no-check', 'modes', 'gate', 'classic', 'doctrine', 'resources', 'expansions', 'generals', 'versus']);
  for (const k of opt.keys()) if (!known.has(k)) throw new Error(`unknown option --${k}`);

  const p = opt.get('pairings') ?? 'all';
  const pairings = p === 'all' ? allPairings() : p.split(',').map((s) => {
    const [a, b, ...rest] = s.trim().split('-');
    if (a === undefined || b === undefined || rest.length > 0 || !isFaction(a) || !isFaction(b)) throw new Error(`--pairings entry "${s}" is not Faction-Faction (factions: ${U2050_FACTION_NAMES.join(', ')})`);
    return [a, b] as [U2050FactionName, U2050FactionName];
  });

  let sides: [AiDifficulty, AiDifficulty] = ['normal', 'normal'];
  if (opt.has('difficulty')) { const d = opt.get('difficulty') as string; if (!DIFFS.includes(d)) throw new Error(`--difficulty is easy, normal or hard`); sides = [d as AiDifficulty, d as AiDifficulty]; }
  if (opt.has('sides')) {
    const [x, y, ...rest] = (opt.get('sides') as string).split(':');
    if (x === undefined || y === undefined || rest.length > 0 || !DIFFS.includes(x) || !DIFFS.includes(y)) throw new Error('--sides is <difficulty>:<difficulty>, e.g. easy:normal');
    sides = [x as AiDifficulty, y as AiDifficulty];
  }
  const starts = opt.get('starts') ?? 'both';
  if (starts !== 'both' && starts !== 'as-listed') throw new Error('--starts is both or as-listed');
  const sizes = (opt.get('mapsize') ?? 'S').split(',').map((x) => x.trim());
  if (sizes.length === 0 || sizes.some((x) => x !== 'S' && x !== 'M')) throw new Error('--mapsize is S, M or S,M (1v1)');
  const resources = opt.get('resources');
  if (opt.has('resources') && resources !== 'low' && resources !== 'standard' && resources !== 'high') throw new Error('--resources is low, standard or high');
  const expansions = opt.has('expansions') ? Number(opt.get('expansions')) : undefined;
  if (expansions !== undefined && (opt.get('expansions') === '' || !Number.isInteger(expansions) || expansions < 0 || expansions > 4)) throw new Error('--expansions is a whole number 0..4');
  const maps = (opt.get('maps') ?? '').split(',').map((s) => s.trim()).filter((s) => s !== '');
  // --gate: the gate set (docs/tools/balance.md): map seeds 1 to 8, sim seeds 1 to 6, both starts, every pairing: 96 games per cross pairing and 48 per mirror. Options given next to it still win.
  const gate = opt.has('gate');
  const mapSeeds = opt.has('mapseeds') ? ints(opt.get('mapseeds') as string, 'mapseeds') : maps.length > 0 ? [] : gate ? GATE_MAP_SEEDS : [1, 2, 3];
  let simSeeds = gate ? [1, 2, 3, 4, 5, 6] : [1];
  if (opt.has('seeds')) { const n = Number(opt.get('seeds')); if (!Number.isInteger(n) || n < 1) throw new Error('--seeds is a count of sim seeds (1..N)'); simSeeds = Array.from({ length: n }, (_, i) => i + 1); }
  if (opt.has('simseeds')) simSeeds = ints(opt.get('simseeds') as string, 'simseeds');
  const minutes = Number(opt.get('minutes') ?? 30);
  if (!(minutes > 0)) throw new Error('--minutes must be positive');
  const jobs = Number(opt.get('jobs') ?? 2);
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error('--jobs is a whole number, 1 or more');
  const noRush = Number(opt.get('no-rush') ?? 0);
  if (!(noRush >= 0)) throw new Error('--no-rush is a number of minutes');
  const cash = opt.has('cash') ? Number(opt.get('cash')) : undefined;
  if (cash !== undefined && !(cash >= 0)) throw new Error('--cash is a number');
  const modesArg = (opt.get('modes') ?? DEFAULT_MODE).trim();
  const modes: Partial<Record<U2050FactionName, string>> = {};
  if (modesArg !== 'none') for (const f of U2050_FACTION_NAMES) if (!hasGenerals(f)) modes[f] = MODES.includes(modesArg) ? modesArg : DEFAULT_MODE;
  for (const e of (modesArg === 'none' || MODES.includes(modesArg) ? '' : modesArg).split(',').map((s) => s.trim()).filter((s) => s !== '')) {
    const [f, m, ...rest] = e.split('=');
    if (f === undefined || m === undefined || rest.length > 0 || !isFaction(f) || !MODES.includes(m)) throw new Error(`--modes entry "${e}" is not Faction=mode, a mode for every faction, or none (modes: ${MODES.join(', ')})`);
    if (hasGenerals(f)) throw new Error(`--modes entry "${e}": ${f} has generals (${generalsOf(f).map((g) => g.key).join(', ')}), not modes; use --generals ${f}=<general>`);
    modes[f] = m;
  }
  let generalSets: GeneralSet[] | undefined;
  let versus: VersusSet[] | undefined;
  if (opt.has('generals') && /^\s*[12]:/.test(opt.get('generals') as string)) versus = parseVersus(opt.get('generals') as string);
  else if (opt.has('generals')) generalSets = parseGeneralSets(opt.get('generals') as string);
  if (opt.has('versus')) {
    if (versus !== undefined) throw new Error('--versus and a positional --generals 1:...,2:... both name a mixed mirror: give one');
    versus = parseVersus(opt.get('versus') as string);
  }
  for (const v of versus ?? []) if (!pairings.some(([a, b]) => a === v.faction && b === v.faction)) throw new Error(`--versus ${v.faction}=${v.first}:${v.second} plays the ${v.faction} mirror: add ${v.faction}-${v.faction} to --pairings`);
  const classic: ('first' | 'second')[] = [];
  for (const c of (opt.get('classic') ?? '').split(',').map((x) => x.trim()).filter((x) => x !== '')) {
    if (c !== 'first' && c !== 'second') throw new Error('--classic is first, second or first,second (which listed side plays the hand-written plan)');
    if (!classic.includes(c)) classic.push(c);
  }
  const doctrineText = (opt.get('doctrine') ?? '').trim();
  const doctrine: DoctrineFeature[] = [];
  if (opt.has('doctrine')) {
    if (doctrineText === '' || doctrineText === 'all') doctrine.push(...DOCTRINE_FEATURES);
    else for (const f of doctrineText.split(',').map((x) => x.trim())) {
      if (!(DOCTRINE_FEATURES as readonly string[]).includes(f)) throw new Error(`--doctrine entry "${f}" is not a feature (${DOCTRINE_FEATURES.join(', ')}, or all)`);
      if (!doctrine.includes(f as DoctrineFeature)) doctrine.push(f as DoctrineFeature);
    }
  }
  return {
    pairings, sides, modes, ...(generalSets === undefined ? {} : { generalSets }), ...(versus === undefined ? {} : { versus }), classic, doctrine, starts, mapSeeds, mapSizes: sizes as ('S' | 'M')[], maps, ...(resources === undefined ? {} : { resources: resources as ResourceLevel }), ...(expansions === undefined ? {} : { expansions }), simSeeds, minutes, noRushMinutes: noRush, ...(cash === undefined ? {} : { cash }), jobs,
    ...(opt.has('out') ? { out: opt.get('out') as string } : {}),
    spotlight: (opt.get('spotlight') ?? '').split(',').map((s) => s.trim()).filter((s) => s !== ''),
    check: !opt.has('no-check'),
  };
}

/** Every match the options name, in a fixed order. A pairing played from both starts swaps factions and difficulties together; a mirror of equal difficulties is one match, not two. */
export function planMatches(o: BalanceOptions): MatchSpec[] {
  const refs: MapRef[] = [...o.mapSizes.flatMap((size) => o.mapSeeds.map((seed) => ({ kind: 'gen' as const, seed, size, ...(o.resources === undefined ? {} : { resources: o.resources }), ...(o.expansions === undefined ? {} : { expansions: o.expansions }) }))), ...o.maps.map((slug) => ({ kind: 'core' as const, slug }))];
  const specs: MatchSpec[] = [];
  const seen = new Set<string>();
  // each set of generals plays the whole pairing list; a set that leaves every side Standard is the plain run, so the sets that do not touch a pairing's factions repeat its matches, and `seen` drops the repeats
  // a mixed mirror (`--versus`) is a set of its own that plays only its faction's mirror pairing, the two generals swapping starts with the sides
  const runs: { set: GeneralSet; versus?: VersusSet }[] = [...(o.generalSets ?? (o.versus === undefined ? [{}] : [])).map((set) => ({ set })), ...(o.versus ?? []).map((versus) => ({ set: {}, versus }))];
  for (const { set, versus } of runs) for (const [a, b] of o.pairings) {
    if (versus !== undefined && !(a === versus.faction && b === versus.faction)) continue;
    const first = o.classic.includes('first');
    const second = o.classic.includes('second');
    const orders: { f: [U2050FactionName, U2050FactionName]; d: [AiDifficulty, AiDifficulty]; c: [boolean, boolean]; swapped: boolean }[] = [{ f: [a, b], d: o.sides, c: [first, second], swapped: false }];
    if (o.starts === 'both') orders.push({ f: [b, a], d: [o.sides[1], o.sides[0]], c: [second, first], swapped: true });
    for (const map of refs) for (const simSeed of o.simSeeds) for (const ord of orders) {
      const spec: MatchSpec = { factions: ord.f, difficulties: ord.d, map, simSeed, minutes: o.minutes, noRushMinutes: o.noRushMinutes, ...(o.cash === undefined ? {} : { cash: o.cash }), ...(Object.keys(o.modes).length === 0 || (o.modes[ord.f[0]] ?? '') + (o.modes[ord.f[1]] ?? '') === '' ? {} : { modes: [o.modes[ord.f[0]] ?? '', o.modes[ord.f[1]] ?? ''] as [string, string] }), ...(o.classic.length === 0 ? {} : { classic: ord.c }), ...(o.doctrine.length === 0 ? {} : { doctrine: o.doctrine }) };
      const generals = (versus !== undefined ? (ord.swapped ? [versus.second, versus.first] : [versus.first, versus.second]).map((k) => (k === STANDARD ? '' : k)) : ord.f.map((f) => (set[f] === undefined || set[f] === STANDARD ? '' : set[f] as string))) as [string, string];
      if (generals.some((g) => g !== '')) spec.generals = generals;
      const key = JSON.stringify(spec);
      if (seen.has(key)) continue;
      seen.add(key);
      specs.push(spec);
    }
  }
  return specs;
}
