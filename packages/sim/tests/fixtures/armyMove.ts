// An army on a plain move order through enemies, on the committed 2050 rules (solar.io: "Units walk away under fire", at army size; rule F, ai/states/moveFire.ts). A person's side (Argent, Retaliation on or
// off) owns a block of turreted vehicles, a mix of the twelve; two lines of armed enemy vehicles (Kiln) stand beside the road; the whole block gets one `move` order down the road between the lines.
// The enemies are healed every tick, so the incoming fire is the same fire whatever the army does (a run with Retaliation on and one with it off are comparable unit for unit). Reusable: the test
// (tests/u2050/moveFireArmy.test.ts) and anyone who wants to time or profile this world build it here.
//
// Timing it by hand (the bench tool plays game saves only; this world is a test fixture, not a save), from the repo root:
//   npx tsx -e "import {buildArmyMove} from './packages/sim/tests/fixtures/armyMove'; const a=buildArmyMove({retaliation:true}); a.order(); const t=performance.now(); for(let i=0;i<600;i++)a.tick(); console.log((performance.now()-t)/600,'ms/tick')"
import type { SimEvent, SimObject } from '../../src';
import { u2050World } from './u2050';
import type { U2050World } from './u2050';

export const ARGENT = 1;
export const KILN = 2;

/** The twelve turreted 2050 vehicles (the Hail and the Pyre are not turreted). */
export const TURRETED = ['Sabre', 'Anvil', 'Vigil', 'Dart', 'Rattler', 'Ram', 'Ember', 'Lumen', 'Magpie', 'Skitter', 'Brand', 'Thresher'].map((n) => `u2050.${n}`);

/** The army starts as a block of `COLUMNS` columns, `SPACING` apart, behind `START_X` on the road line `ROAD_Y`, and is ordered to `END_X` on the same line. */
export const ROAD_Y = 400;
export const START_X = 250;
export const END_X = 900;
const COLUMNS = 6;
const SPACING = 40;

/** The enemy line: vehicles that can hit a vehicle, `LATERAL` off the road on both sides, `ALONG` apart, from `LINE_X0` on; plus two unarmed aircraft over the road for the Lumens' anti-air gun. */
const FOES = ['u2050.Sabre', 'u2050.Ram', 'u2050.Thresher', 'u2050.Rattler', 'u2050.Vigil'];
const LATERAL = 170;
const ALONG = 28;
const LINE_X0 = 340;
const FOES_PER_SIDE = 10;

export interface ArmyOptions {
  /** The person's Retaliation option for the army's side. */
  retaliation: boolean;
  /** Vehicles of each of the twelve templates (default 4: an army of 48). */
  perTemplate?: number;
  /** The enemy line's templates, cycled (default: five armed vehicles). */
  foeTemplates?: string[];
  /** The army is healed every tick, as the enemies are: nothing dies, so two runs differ only in what the test changes (a death leaves a wreck that re-paths the whole crowd, see the test's notes). Default false. */
  invulnerable?: boolean;
}

export interface Army {
  w: U2050World;
  /** The army, in the order it was made (template by template). */
  units: SimObject[];
  /** The armed enemies and the aircraft. */
  foes: SimObject[];
  to: { x: number; y: number };
  /** Orders the army (default: every unit still alive; or `only`, those of it that are listed) to move to `to`, as the person's one plain move order (re-issuing is the same call). */
  order(only?: readonly SimObject[]): void;
  /** One sim tick, then the enemies are healed; returns the tick's events. */
  tick(): SimEvent[];
}

export function buildArmyMove(o: ArmyOptions): Army {
  const w = u2050World(1);
  if (o.retaliation) w.world.enqueue({ type: 'setRetaliation', player: ARGENT, on: true });
  const per = o.perTemplate ?? 4;
  const foeTemplates = o.foeTemplates ?? FOES;
  const units: SimObject[] = [];
  let k = 0;
  for (const template of TURRETED) {
    for (let i = 0; i < per; i++, k++) {
      const col = k % COLUMNS;
      const row = Math.floor(k / COLUMNS);
      units.push(w.make(template, ARGENT, START_X - col * SPACING, ROAD_Y + (row % 8 - 3.5) * SPACING));
    }
  }
  const foes: SimObject[] = [];
  for (let i = 0; i < FOES_PER_SIDE; i++) {
    for (const side of [-1, 1]) foes.push(w.make(foeTemplates[(i + (side > 0 ? 2 : 0)) % foeTemplates.length]!, KILN, LINE_X0 + i * ALONG, ROAD_Y + side * LATERAL));
  }
  foes.push(w.make('u2050.Ferry', KILN, LINE_X0 + 100, ROAD_Y), w.make('u2050.Ferry', KILN, LINE_X0 + 160, ROAD_Y));
  const to = { x: END_X, y: ROAD_Y };
  return {
    w,
    units,
    foes,
    to,
    order(only) {
      const alive = (only ?? units).filter((u) => w.world.get(u.id) !== undefined).map((u) => u.id);
      w.world.enqueue({ type: 'move', player: ARGENT, objects: alive, to }, 'player');
    },
    tick() {
      const ev = w.run(1);
      for (const f of o.invulnerable === true ? [...foes, ...units] : foes) f.slots.body?.heal(f.slots.body.maxHealth);
      return ev;
    },
  };
}
