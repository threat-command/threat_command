// The scripted help Normal needs against a full Kiln AI (1.1 Landfall): the autopilot spends its cash on support units and sends what it has in ones and twos, so the fight never
// ends. This player queues tanks and rocket soldiers with its spare cash, waits at home until it has an army, and then sends the whole army at the Kiln base together.
import type { Run } from './missionHost';
import { order, owned } from './missionDriver';

const TANKS = ['u2050.Vigil', 'u2050.Sabre'];
const SOLDIER = 'u2050.Lancer';
const LINE = new Set([...TANKS, SOLDIER, 'u2050.Warden', 'u2050.Mantis', 'u2050.Lumen']);
/** What an attack takes down first in the Kiln base: its guns, then its factories, then the hub that rebuilds them. */
const FIRST = ['RotaryTurret', 'Blockhouse', 'AssemblyPlant', 'DrillYard', 'CommandBunker', 'Airstrip', 'SupplyYard'].map((x) => `u2050.${x}`);
type Obj = ReturnType<typeof owned>[number];
const structure = (o: Obj): boolean => o.template.kinds.includes('structure');
const armed = (o: Obj): boolean => !structure(o) && o.template.kinds.includes('canAttack') && o.template.kinds.includes('selectable');
const money = (run: Run): number => (run.world.players[1] as { money?: number } | undefined)?.money ?? 0;
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** The line units (tanks, rocket soldiers, Wardens, gunships) slot 1 has. */
export const lineOf = (run: Run): Obj[] => owned(run, 1).filter((o) => LINE.has(o.template.id));

export class Assault {
  private out = false;
  constructor(private readonly from: number, private readonly mass: number, private readonly reserve = 0, private readonly focus = false) {}

  /** Call every tick. */
  drive(run: Run, tick: number): void {
    if (tick % 90 === 0 && tick >= this.from) this.train(run);
    if (tick % 150 === 0 && tick >= this.from) this.lead(run);
  }

  private train(run: Run): void {
    const mine = owned(run, 1);
    const train = (from: Obj, template: string): void => run.host.handle({ t: 'command', command: { type: 'train', player: 1, objects: [from.id], template, count: 1 } });
    for (const f of mine.filter((o) => o.template.id === 'u2050.Foundry')) if (money(run) >= 1600 + this.reserve) for (const t of TANKS) train(f, t);
    for (const m of mine.filter((o) => o.template.id === 'u2050.MusterPoint')) if (money(run) >= 800 + this.reserve) train(m, SOLDIER);
  }

  private lead(run: Run): void {
    const army = owned(run, 1).filter(armed);
    const line = lineOf(run);
    if (line.length >= this.mass) this.out = true; else if (line.length < this.mass / 3) this.out = false;
    if (!this.out) return;
    const foes = owned(run, 2).filter((o) => !o.template.kinds.includes('projectile') && !o.template.kinds.includes('unattackable'));
    if (foes.length === 0 || line.length === 0) return;
    const at = { x: line.reduce((s, o) => s + o.pos.x, 0) / line.length, y: line.reduce((s, o) => s + o.pos.y, 0) / line.length };
    // in the base with the field mostly clear: guns first, then what makes units, one building at a time, everybody on it
    const near = foes.filter((o) => dist(o.pos, at) < 500);
    if (this.focus && near.filter((o) => armed(o)).length * 2 <= line.length) {
      const rank = (o: Obj): number => { const i = FIRST.indexOf(o.template.id); return i < 0 ? FIRST.length : i; };
      const target = near.filter((o) => structure(o) && FIRST.includes(o.template.id)).sort((a, b) => rank(a) - rank(b) || dist(a.pos, at) - dist(b.pos, at))[0];
      if (target !== undefined) { run.host.handle({ t: 'command', command: { type: 'attackObject', player: 1, objects: army.map((o) => o.id), target: target.id } }); return; }
    }
    const goal = foes.reduce((a, b) => (dist(b.pos, at) < dist(a.pos, at) ? b : a));
    order(run, army.map((o) => o.id), goal.pos, 'attackMove');
  }
}
