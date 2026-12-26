// Owner: WP-A (Particles and FX). The looks of the 2050 powers that touch a whole army or a whole base (docs/client/power-looks.md): Blackout, the capstones, the hacks, Recall, Conscription,
// Overclock, Lean Draw, Stand Fast and Hardline. The model is pure and tested (`packages/client/src/fx/powerLook.ts`, `powerMarks.ts`); this file feeds it the events and the snapshot and
// hands what it says to the three things that draw: the skins (powerSkin.ts, through the unit layer), the marks (one batch) and the night of a Blackout.
//
// It adds nothing to the sim and asks nothing of it: the events are the ones the client is sent, the objects are the ones in its snapshot. With no power running it costs a few comparisons a
// frame and draws nothing.
import type { Scene } from '@babylonjs/core';
import type { SimEvent } from '@threat-command/sim';
import { FACTION_LIGHT, MarkBuffer, PowerMarks, PowerRuns, nightFront, powerBook } from '@threat-command/client/fx/index';
import type { MarkContext, PowerEvent, PowerPose, PowerRun, PowerRunRow, PowerWorld } from '@threat-command/client/fx/index';
import { NightPatch, PowerMarkRenderer } from './powerMarkRenderer';
import type { WornSkin } from './powerSkin';

export interface PowerLayerOptions {
  readonly rules: Parameters<typeof powerBook>[0];
  readonly world: PowerWorld;
  ground(x: number, y: number): number;
  size(template: string): { readonly r: number; readonly h: number };
  /** The quality's particle share, 0..1. */
  density(): number;
}

/** What the unit layer asks of the powers for each object it draws (render/units.ts). */
export interface PowerDress {
  /** 0 lit to 1 dark when a power holds the lights of a building, null when the ordinary low-power look decides. */
  lights(p: PowerPose): number | null;
  /** Fills what the object wears; false when nothing. */
  skin(p: PowerPose, out: WornSkin): boolean;
}

export class PowerLayer implements PowerDress {
  readonly runs: PowerRuns;
  readonly marks = new MarkBuffer();
  private readonly writer = new PowerMarks();
  private readonly draw: PowerMarkRenderer;
  private readonly nights = new Map<PowerRun, Map<number, NightPatch>>();
  private readonly ctx: MarkContext;
  private time = 0;
  /** Off: nothing is drawn (QA: the picture before and after, and what it costs). */
  enabled = true;

  constructor(private readonly scene: Scene, private readonly o: PowerLayerOptions) {
    this.runs = new PowerRuns(powerBook(o.rules));
    this.draw = new PowerMarkRenderer(scene);
    const none: ReadonlyMap<number, PowerPose> = new Map();
    this.ctx = { time: 0, cur: none, prev: none, alpha: 1, world: o.world, size: (t) => o.size(t), ground: (x, y) => o.ground(x, y), density: 1 };
  }

  event(e: SimEvent): void { this.runs.event(e as unknown as PowerEvent); }

  /**
   * The state for this frame. Called before the units are synced, so what they wear is of the same moment as the marks round them. `blocks` are the snapshot's player blocks, in
   * player order: the running powers each carries begin here if the layer was not told of their launch (a load, a late join).
   */
  advance(tick: number, alpha: number, cur: ReadonlyMap<number, PowerPose>, prev: ReadonlyMap<number, PowerPose>, blocks: readonly { readonly runs: readonly PowerRunRow[] }[]): void {
    this.time = tick + alpha;
    this.runs.sync(tick, cur, prev, this.o.world);
    blocks.forEach((b, by) => this.runs.seed(by, b.runs, tick, this.o.world));
    const c = this.ctx; c.time = this.time; c.alpha = alpha; c.cur = cur; c.prev = prev; c.density = this.o.density();
  }

  lights(p: PowerPose): number | null { return this.enabled ? this.runs.lights(p, this.time) : null; }

  skin(p: PowerPose, out: WornSkin): boolean {
    if (!this.enabled || !this.runs.skin(p, this.time, this.o.world, out)) return false;
    const g = this.o.size(p.template);
    out.r = g.r; out.h = g.h; out.time = this.time % 36000;
    return true;
  }

  /** Draws the marks and the nights. */
  render(): void {
    if (this.enabled) this.writer.write(this.runs, this.ctx, this.marks); else this.marks.begin();
    this.draw.update(this.marks, this.time);
    if (this.nights.size === 0 && this.runs.nights.size === 0) return;
    for (const [run, patches] of this.nights) if (!this.enabled || !this.runs.nights.has(run)) { for (const n of patches.values()) n.dispose(); this.nights.delete(run); }
    if (!this.enabled) return;
    for (const [run, plans] of this.runs.nights) {
      let patches = this.nights.get(run);
      if (patches === undefined) { patches = new Map(); this.nights.set(run, patches); }
      for (const [victim, plan] of plans) {
        let n = patches.get(victim);
        if (n === undefined) { n = new NightPatch(this.scene, plan, this.ctx.ground, victim * 3.71, FACTION_LIGHT.null); patches.set(victim, n); }
        const at = nightFront(run, plan, this.time);
        n.show(at.front, plan.reach, at.dark, this.time);
      }
    }
  }

  dispose(): void {
    this.draw.dispose();
    for (const patches of this.nights.values()) for (const n of patches.values()) n.dispose();
    this.nights.clear(); this.runs.clear(); this.writer.clear();
  }
}
