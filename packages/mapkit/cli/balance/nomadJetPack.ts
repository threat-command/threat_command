// `npx tsx packages/mapkit/cli/balance/nomadJetPack.ts [minutes]`: eleven Fray balance matches (the harness `npm run balance` plays: `setupAiMatch`, 1v1 on generated maps) and, per match, whether the
// Fray AI trained a Nomad and whether his jet pack launched (`specialPowerFired` of the Nomad ability). It reads the event stream and changes nothing; the same eleven every run, so a before and
// an after compare.
import type { SimEvent } from '@threat-command/sim';
import { setupAiMatch } from '../mapAi';
import type { AiDifficulty } from '../mapAi';
import { U2050_FACTIONS, u2050Content } from '../u2050Host';
import type { U2050FactionName } from '../u2050Host';
import { TICKS_PER_SECOND, loadMap } from './match';

const NOMAD = 'u2050.Nomad';
const POWER = 'u2050.Ability_NomadJetPack';
const ONLY = process.env['ONLY'] === undefined ? null : Number(process.env['ONLY']);
const MATCHES: readonly { foe: U2050FactionName; fray: AiDifficulty; foeLevel: AiDifficulty; seed: number }[] = [
  { foe: 'Argent', fray: 'normal', foeLevel: 'normal', seed: 1 },
  { foe: 'Kiln', fray: 'normal', foeLevel: 'normal', seed: 2 },
  { foe: 'Fray', fray: 'normal', foeLevel: 'normal', seed: 3 },
  { foe: 'Argent', fray: 'hard', foeLevel: 'hard', seed: 4 },
  { foe: 'Kiln', fray: 'hard', foeLevel: 'hard', seed: 5 },
  { foe: 'Fray', fray: 'hard', foeLevel: 'hard', seed: 6 },
  { foe: 'Argent', fray: 'normal', foeLevel: 'hard', seed: 7 },
  { foe: 'Kiln', fray: 'normal', foeLevel: 'hard', seed: 8 },
  { foe: 'NullDirective', fray: 'normal', foeLevel: 'normal', seed: 9 },
  { foe: 'Argent', fray: 'hard', foeLevel: 'normal', seed: 10 },
  { foe: 'Kiln', fray: 'hard', foeLevel: 'normal', seed: 11 },
];
const minutes = Number(process.argv[2] ?? 14);
let trainedIn = 0;
let usedIn = 0;
for (const m of MATCHES) {
  if (ONLY !== null && m.seed !== ONLY) continue;
  const c = await loadMap({ kind: 'gen', seed: m.seed, size: 'S' });
  const { world, ids } = setupAiMatch(c, {
    game: '2050', seed: m.seed, factions: [U2050_FACTIONS.Fray, U2050_FACTIONS[m.foe]], difficulties: [m.fray, m.foeLevel], cash: u2050Content().gameData.defaultStartingCash,
  });
  const fray = ids[0]!;
  let trained = 0;
  let launched = 0;
  let firstTrained = -1;
  for (let t = 1; t <= minutes * 60 * TICKS_PER_SECOND; t++) {
    const r = world.step();
    for (const e of r.events as readonly SimEvent[]) {
      if (e.type === 'objectCreated' && e.template === NOMAD && e.owner === fray) { trained++; if (firstTrained < 0) firstTrained = t; }
      if (e.type === 'specialPowerFired' && e.power === POWER && e.player === fray) launched++;
    }
    if (process.env['TRACE'] !== undefined) {
      for (const e of r.events as readonly SimEvent[]) if ((e.type === 'specialPowerReady' && e.power === POWER) || e.type === 'jetPackLanded') console.log(`  ${Math.round(t / 30)} s ${e.type}`);
      if (t % 300 === 0) for (const o of world.objects()) if (o.template.id === NOMAD && o.owner === fray) console.log(`  ${Math.round(t / 30)} s nomad at ${Math.round(o.pos.x)},${Math.round(o.pos.y)} hp ${Math.round(o.slots.body?.health ?? 0)}`);
    }
    if (r.events.some((e) => e.type === 'gameOver')) break;
  }
  if (trained > 0) trainedIn++;
  if (launched > 0) usedIn++;
  console.log(`fray ${m.fray} vs ${m.foe} ${m.foeLevel} seed ${m.seed}: nomads trained ${trained} (first at ${firstTrained < 0 ? '-' : Math.round(firstTrained / TICKS_PER_SECOND)} s), jet pack launched ${launched}`);
}
console.log(`matches ${MATCHES.length} (${minutes} min): Nomad trained in ${trainedIn}, jet pack used in ${usedIn}`);
