// The scrap-kit rule (ai-roster D2, Fray): a unit that takes kits (the `scrapKits` component) and stands within fitting range of a fitting place is fitted with the kit its plan wants, paid in scrap.
//
// It names no unit and no kit. The plan carries the choice as object lists of the compiled plan (`kits` of the build order, tools/content/build-ai.ts):
//   `Kit <rank> <kit upgrade id>`   the units that take this kit by default; lower ranks are fitted first (a unit's kits in order of preference)
//   `KitAnswer <kit upgrade id>`    enemy objects that call this kit forward: while the enemy owns one, any unit that takes the kit is fitted with it before its defaults (the anti-air kit against aircraft)
// A unit is looked at once in `SCAN_TICKS` ticks at its own offset. The first wanted kit it lacks is the one it waits for: if the side's scrap does not cover it, nothing cheaper is fitted in its place.
// The order is `fitKit` for that one unit; the sim spends the scrap, and refuses a unit that is not near a fitting place, which this rule checks first. The pass is stateless: it keeps nothing, writes
// nothing to the hash, reserves no unit and draws no random number. It runs only while the doctrine's `abilities` feature is on, as every pass of the seam.

import type { HashWriter, ObjectView } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each unit is looked at once in this many ticks (the same interval as every doctrine scan). */
const SCAN_TICKS = 15;
const KIT_LIST = /^Kit (\d+) (.+)$/;
const ANSWER_LIST = /^KitAnswer (.+)$/;

interface KitConfig { kits: readonly { upgrade: string; scrap: number }[]; fitAt: readonly string[]; fitRange: number }
const kitsOf = (o: ObjectView): KitConfig | undefined => o.template.components.find((c) => c.type === 'scrapKits')?.config as KitConfig | undefined;

/** The plan's kit wishes: per kit, the default ranks (`rank`, units) and the enemy templates that answer-call it. Rebuilt from the plan's lists, which never change after the plan is read. */
export function kitWishes(lists: ReadonlyMap<string, readonly string[]>): { defaults: { rank: number; kit: string; units: ReadonlySet<string> }[]; answers: Map<string, ReadonlySet<string>> } {
  const defaults: { rank: number; kit: string; units: ReadonlySet<string> }[] = [];
  const answers = new Map<string, ReadonlySet<string>>();
  for (const name of [...lists.keys()].sort()) {
    const d = KIT_LIST.exec(name);
    if (d !== null) { defaults.push({ rank: Number(d[1]), kit: d[2] as string, units: new Set(lists.get(name)) }); continue; }
    const a = ANSWER_LIST.exec(name);
    if (a !== null) answers.set(a[1] as string, new Set(lists.get(name)));
  }
  defaults.sort((x, y) => x.rank - y.rank || (x.kit < y.kit ? -1 : x.kit > y.kit ? 1 : 0));
  return { defaults, answers };
}

/**
 * The kit one unit waits for: a kit it takes and lacks, an answered one first (the enemy owns an object that calls it forward), then its plan defaults by rank. Null when it wants none.
 * `enemyTemplates` is read lazily: the enemy's objects are scanned only when some answer applies to a kit the unit could take.
 */
export function wantedKit(unit: ObjectView, cfg: KitConfig, wishes: ReturnType<typeof kitWishes>, enemyHas: (templates: ReadonlySet<string>) => boolean): string | null {
  const takes = new Set(cfg.kits.map((k) => k.upgrade));
  for (const [kit, triggers] of [...wishes.answers.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    if (takes.has(kit) && !unit.upgrades.has(kit) && enemyHas(triggers)) return kit;
  }
  for (const d of wishes.defaults) if (d.units.has(unit.template.id) && takes.has(d.kit) && !unit.upgrades.has(d.kit)) return d.kit;
  return null;
}

export class ScrapKitPass implements DoctrinePass {
  readonly name = 'scrapKits';
  // A cache, not saved: the plan's wishes, read from `ai.lists` on first use (the plan never changes them); a load starts at null and reads them again
  private wishes: ReturnType<typeof kitWishes> | null = null;

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const me = ai.w.players[ai.player];
    if (me === undefined || (me.scrap ?? 0) <= 0) return;
    if (this.wishes === null) this.wishes = kitWishes(ai.lists);
    const wishes = this.wishes;
    if (wishes.defaults.length === 0 && wishes.answers.size === 0) return;
    // persist: transient - the enemy's objects, scanned at most once inside one update call
    let enemy: ObjectView[] | null = null;
    const enemyHas = (templates: ReadonlySet<string>): boolean => {
      enemy ??= [...ai.w.objects()].filter((o) => o.owner !== ai.player && o.owner !== 0 && isAlive(o) && ai.w.relationship(ai.player, o.owner) === 'enemies');
      return enemy.some((o) => templates.has(o.template.id));
    };
    for (const u of [...ai.tv.mine].sort((a, b) => a.id - b.id)) {
      if ((u.id + tick) % SCAN_TICKS !== 0 || !isUnit(u) || !isAlive(u) || isUnderConstruction(u) || u.containedBy !== null || ctx.backedOff(u.id)) continue;
      const cfg = kitsOf(u);
      if (cfg === undefined) continue;
      const kit = wantedKit(u, cfg, wishes, enemyHas);
      if (kit === null) continue;
      const price = cfg.kits.find((k) => k.upgrade === kit)?.scrap ?? Number.POSITIVE_INFINITY;
      if ((me.scrap ?? 0) < price) continue;
      const here = ai.w.queries.inRange({ x: u.pos.x, y: u.pos.y, z: 0 }, cfg.fitRange, 'boundingCircle2d', (o) => o.owner === ai.player && o.id !== u.id && isAlive(o) && !isUnderConstruction(o) && cfg.fitAt.includes(o.template.id));
      if (here.length === 0) continue;
      ctx.issue({ type: 'fitKit', player: ai.player, objects: [u.id], kit });
    }
  }

  writeHash(_h: HashWriter): void {}
  holds(): boolean { return false; }
  missions(): readonly PassMission[] { return []; }
}

persistClasses(ScrapKitPass);
