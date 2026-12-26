// `npm run maps:hero -- calder-ford|hollow-pines|saltreach|marrowdyke|ashgrove|brightmesa|redcut|ironvale|coldwater|hollowmere [--out DIR]`: writes a hero map's source folder to content/maps/core/<slug>/ and its camera spots beside this script.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SPOTS, writeCalderFord } from './calder-ford';
import { SPOTS as HOLLOW_SPOTS, writeHollowPines } from './hollow-pines';
import { SPOTS as ASH_SPOTS, writeAshgrove } from './ashgrove';
import { SPOTS as MARROW_SPOTS, writeMarrowdyke } from './marrowdyke';
import { SPOTS as SALT_SPOTS, writeSaltreach } from './saltreach';
import { SPOTS as BRIGHT_SPOTS, writeBrightmesa } from './brightmesa';
import { SPOTS as REDCUT_SPOTS, writeRedcut } from './redcut';
import { SPOTS as COLD_SPOTS, writeColdwater } from './coldwater';
import { SPOTS as HOLLOWMERE_SPOTS, writeHollowmere } from './hollowmere';
import { SPOTS as IRON_SPOTS, writeIronvale } from './ironvale';

const repo = (rel: string): string => fileURLToPath(new URL(`../../../${rel}`, import.meta.url));
const MAPS: Record<string, { write: (out: string) => { folder: string; objects: number }; spots: readonly unknown[] }> = {
  'calder-ford': { write: writeCalderFord, spots: SPOTS },
  'hollow-pines': { write: writeHollowPines, spots: HOLLOW_SPOTS },
  saltreach: { write: writeSaltreach, spots: SALT_SPOTS },
  marrowdyke: { write: writeMarrowdyke, spots: MARROW_SPOTS },
  ashgrove: { write: writeAshgrove, spots: ASH_SPOTS },
  brightmesa: { write: writeBrightmesa, spots: BRIGHT_SPOTS },
  redcut: { write: writeRedcut, spots: REDCUT_SPOTS },
  coldwater: { write: writeColdwater, spots: COLD_SPOTS },
  hollowmere: { write: writeHollowmere, spots: HOLLOWMERE_SPOTS },
  ironvale: { write: writeIronvale, spots: IRON_SPOTS },
};
const slug = process.argv[2] ?? '';
const map = MAPS[slug];
if (map === undefined) { console.error(`usage: npm run maps:hero -- ${Object.keys(MAPS).join('|')} [--out DIR]`); process.exit(2); }
const out = process.argv.includes('--out') ? (process.argv[process.argv.indexOf('--out') + 1] as string) : repo(`content/maps/core/${slug}`);
const r = map.write(out);
writeFileSync(fileURLToPath(new URL(`./${slug}.spots.json`, import.meta.url)), `${JSON.stringify({ map: slug, spots: map.spots }, null, 2)}\n`);
console.log(`wrote ${r.folder} (${r.objects} objects)`);
