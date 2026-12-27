// A mission's driver in the game (docs/plans/campaign.md section 4), shaped like the challenge run: it reads the sim's mission view each frame and its `missionSay`
// and `missionObjective` events, keeps the objectives' states, the shown timers and the comms log, and paints the panel (behind `MissionPanelView`). The camera
// is set once, as the mission opens; a `missionCamera` later marks the radar instead (`App`). The areas the document marks shown go to the map as rings for the mission's whole life
// (docs/plans/campaign-act2.md R1, `areas.ts`), and its marks join them while their objective is open. At the end it turns the panel into the result card, saves a win, and gives the score
// screen its line. A mission played as a side it let you pick (the finale) runs as that side's: its brief and win debrief cards, its allies, its side on the card. It issues no command; it only reads. The shell owns its life (it starts it with the game and ends it with the game).
import { TICKS_PER_SECOND } from '@threat-command/sim';
import type { MissionView, SimEvent, VictoryCause } from '@threat-command/sim';
import type { MissionDifficulty, MissionDoc, ObjectiveState } from '@threat-command/packs';
import { gameClock } from '@threat-command/client/ui/endStats';
import type { Outcome } from '@threat-command/client/ui/endStats';
import { markAreas, shownAreas, targetAreas } from './areas';
import type { ShownArea } from './areas';
import type { CampaignWords } from './content';
import { DIFFICULTY_LABEL, alliesOf, clockOf, completionSeconds, objectiveChanges, objectiveRows, wonRows, objectivesMarker, playerFaction, resultOf, sideName, statesOf, timerRows, timersMarker } from './model';
import type { MissionResult, TimerRow } from './model';
import type { CommsLine, MissionPanelState, MissionPanelView, PanelObjective } from './panel';

/** How long a comms line stays in the panel's head, and a change's flash, in game seconds. */
export const COMMS_SECONDS = 8;
export const FLASH_SECONDS = 4;

export interface MissionRunDeps {
  view: MissionPanelView;
  doc: MissionDoc;
  difficulty: MissionDifficulty;
  words: CampaignWords;
  /** The value of `html[data-mission]` (`<id>:playing|won|lost`); null removes it. */
  mark(value: string | null): void;
  /** Saves a win (the shell merges it into the campaign store). */
  save(seconds: number): void;
  /**
   * A new game reads every change against the states the mission starts with, so the first objective given is flashed. A loaded game takes its first reading as it is: nothing it
   * had before the save flashes again.
   */
  fresh: boolean;
  /** Sets the camera on the mission's opening point; absent in a host that cannot. */
  camera?(x: number, y: number): void;
  /** What the mission calls templates on screen (`MissionDoc.names`); empty once the panel goes. */
  names?(names: Readonly<Record<string, string>>): void;
  /** Draws these areas as rings on the ground and the radar (the App's `setMissionAreas`); an empty list clears them. Absent in a host that cannot. */
  areas?(areas: readonly ShownArea[]): void;
  /** The act this mission closes (its last mission: `finaleOf`), so a win says the act is complete; null or absent for every other mission. */
  finale?: { act: number; name: string | null } | null;
  /** The campaign's close (`campaign.complete`), for the campaign's last mission (`campaignFinaleOf`): a win says the campaign is complete. Null or absent for every other mission. */
  campaignComplete?: { kicker: string; title: string; text: string } | null;
  /**
   * The side the person plays, for a mission that lets them pick one (`sides`): the brief and the win's debrief read that side's own cards first, and the result card names it.
   * `doc` is then that side's projection (`sideDoc`). Null or absent for every other mission.
   */
  side?: string | null;
}

export class MissionRun {
  private states: Map<string, ObjectiveState>;
  private readonly comms: CommsLine[] = [];
  private flash: { text: string; tone: 'new' | 'done' | 'failed'; key: string; tick: number; until: number; done: number; failed: number; given: number } | null = null;
  private tick = 0;
  private live = true;
  /** The panel was left (`dispose`): nothing paints again. */
  private disposed = false;
  private baseline: boolean;
  private ended: 'win' | 'lose' | null = null;
  /** The sim's started timers (`MissionView.timers`), as last read. */
  private timers: MissionView['timers'] = undefined;
  /** The counted objectives' progress (`MissionView.objectives[].tally`), by id, as last read. */
  private tallies = new Map<string, { done: number; need: number }>();
  private outcome: { result: MissionResult; tick: number } | null = null;
  private shownKey = '';
  private flashes = 0;
  /** The last buildings to destroy (`MissionView`'s host fact `missionTargets`), as last read. */
  private targets: Parameters<typeof targetAreas>[0] = [];
  /** The rings last handed to the map. */
  private ringKey: string | null = null;

  constructor(private readonly deps: MissionRunDeps) {
    this.states = statesOf(deps.doc.objectives, null);
    this.baseline = !deps.fresh;
    deps.mark(`${deps.doc.id}:playing`);
    this.rings();
    deps.names?.(deps.doc.names ?? {});
    const open = deps.fresh ? deps.doc.areas.find((a) => a.id === deps.doc.startView) : undefined;
    if (open !== undefined) deps.camera?.(open.circle[0], open.circle[1]);
    this.paint();
  }

  get id(): string { return this.deps.doc.id; }
  get difficulty(): MissionDifficulty { return this.deps.difficulty; }
  /** The mission is playing (not yet ended or left). */
  get running(): boolean { return this.live; }
  /** How it ended, once it has. */
  get result(): MissionResult | null { return this.outcome?.result ?? null; }
  /** Every line said, newest first. */
  get log(): readonly CommsLine[] { return this.comms; }

  /** A game event (the shell forwards the App's event tap). The lines said as the mission ends still reach the result card. */
  event(e: SimEvent): void {
    if (e.type === 'missionSay') this.say(e.tick, e.line);
    // the game's last tick is drained a frame after its game over (the shell reads the end first), so an objective it completes still counts on the result card
    else if (e.type === 'missionObjective' && !this.disposed) this.change(new Map([...this.states, [e.id, e.state]]), e.tick);
    else return;
    if (this.outcome !== null) this.paintResult(); else this.paint();
  }

  /** Per frame, while the game is up: the sim's mission view (absent until its first answer), the game tick, and the outcome once the game is over. */
  frame(f: { mission?: MissionView | null; targets?: Parameters<typeof targetAreas>[0]; tick: number; outcome: Outcome | null }): void {
    if (!this.live) return;
    this.tick = f.tick;
    if (f.mission !== undefined && f.mission !== null && f.mission.id === this.deps.doc.id) {
      this.ended = f.mission.ended;
      this.targets = f.targets ?? [];
      this.timers = f.mission.timers;
      this.tallies = new Map(f.mission.objectives.flatMap((o) => (o.tally === undefined ? [] : [[o.id, o.tally] as const])));
      const now = statesOf(this.deps.doc.objectives, f.mission);
      if (this.baseline) { this.states = now; this.baseline = false; this.rings(); } else this.change(now, f.tick);
    }
    if (f.outcome !== null) { this.finish(f.outcome, f.tick); return; }
    this.paint();
  }

  /** The game is over: the result card, the marker, and a win saved. Once only; `cause` is the sim's (a mission ends with `mission`). */
  finish(outcome: Outcome, tick: number, cause?: VictoryCause): MissionResult {
    if (this.outcome !== null) return this.outcome.result;
    this.live = false;
    // a game over for another cause (a surrender, the last enemy gone some other way) still ends the mission, on the outcome
    const result = resultOf(outcome, cause === 'mission' || this.ended !== null ? this.ended : null);
    this.outcome = { result, tick };
    this.flash = null;
    this.deps.mark(`${this.deps.doc.id}:${result}`);
    if (result === 'won') this.deps.save(completionSeconds(tick));
    this.paintResult();
    return result;
  }

  /** The game was left (quit to the menu, a new game): the panel and the marker go. */
  dispose(): void {
    this.live = false;
    this.disposed = true;
    this.deps.view.hide();
    this.deps.mark(null);
    this.deps.areas?.([]);
    this.deps.names?.({});
  }

  private say(tick: number, line: string): void {
    const said = this.deps.words.say(this.deps.doc, line);
    if (said === null) return;
    const key = `${tick}:${line}`;
    if (this.comms.some((c) => c.key === key)) return;
    this.comms.unshift({ key, tick, clock: gameClock(tick), speaker: said.speaker, text: said.text });
  }

  private change(now: Map<string, ObjectiveState>, tick: number): void {
    const changes = objectiveChanges(this.deps.doc.objectives, this.states, now);
    this.states = now;
    this.rings();
    if (changes.length === 0) return;
    // the changes of one tick are one flash (a trigger completes one objective and gives the next in the same step)
    const same = this.flash !== null && this.flash.tick === tick ? this.flash : null;
    const done = (same?.done ?? 0) + changes.filter((c) => c.state === 'complete').length;
    const failed = (same?.failed ?? 0) + changes.filter((c) => c.state === 'failed').length;
    const given = (same?.given ?? 0) + changes.filter((c) => c.state === 'active').length;
    const parts = [
      done === 0 ? null : done === 1 ? 'Objective complete' : 'Objectives complete',
      failed === 0 ? null : failed === 1 ? 'Objective failed' : 'Objectives failed',
      given === 0 ? null : given === 1 ? 'New objective' : 'New objectives',
    ].filter((x): x is string => x !== null);
    this.flash = { text: parts.join(' · '), tone: failed > 0 ? 'failed' : done > 0 ? 'done' : 'new', key: `f${++this.flashes}`, tick, until: tick + FLASH_SECONDS * TICKS_PER_SECOND, done, failed, given };
  }

  /** The shown areas and the open objectives' marks, sent to the map when they change. */
  private rings(): void {
    const rings = [...shownAreas(this.deps.doc), ...markAreas(this.deps.doc, this.states), ...targetAreas(this.targets)];
    const key = rings.map((a) => a.id).join();
    if (key === this.ringKey) return;
    this.ringKey = key;
    this.deps.areas?.(rings);
  }

  private rows(): PanelObjective[] {
    return objectiveRows(this.deps.doc.objectives, this.states).map((r) => {
      const w = this.deps.words.objective(this.deps.doc, r.id);
      const t = this.tallies.get(r.id);
      return { ...r, title: t === undefined ? w.title : `${w.title}: ${Math.min(t.done, t.need)} of ${t.need}`, hint: w.runs };
    });
  }

  /** The shown timers still running at the tick last read. */
  private timerRows(): TimerRow[] {
    return timerRows(this.deps.doc, { timers: this.timers }, this.tick, (id) => this.deps.words.timer(this.deps.doc, id));
  }

  private panelState(): MissionPanelState {
    const doc = this.deps.doc;
    const newest = this.comms[0];
    const fresh = newest !== undefined && this.tick < newest.tick + COMMS_SECONDS * TICKS_PER_SECOND ? newest : null;
    const flash = this.flash !== null && this.tick < this.flash.until ? this.flash : null;
    return {
      id: doc.id, number: doc.number, name: this.deps.words.brief(doc, this.deps.side)?.title ?? doc.id, faction: playerFaction(doc),
      objectives: this.rows(), marker: objectivesMarker(doc.objectives, this.states), comms: this.comms, fresh,
      more: doc.objectives.some((o) => o.kind === 'primary' && this.states.get(o.id) === 'hidden'),
      flash: flash === null ? null : { text: flash.text, tone: flash.tone, key: flash.key },
      timers: this.timerRows(),
    };
  }

  private paint(): void {
    const s = this.panelState();
    // a running timer changes the key once a second: the panel then rewrites its clock in place
    const key = `${s.marker}|${s.fresh?.key ?? ''}|${s.flash?.key ?? ''}|${s.comms.length}|${timersMarker(s.timers ?? [])}|${s.objectives.map((o) => o.title).join()}`;
    if (key === this.shownKey) return;
    this.shownKey = key;
    this.deps.view.show(s);
  }

  private paintResult(): void {
    const o = this.outcome;
    if (o === null) return;
    const s = this.panelState();
    const won = o.result === 'won';
    const side = this.deps.side ?? null;
    // the lines of the last step that said anything: a loss with its own reason has a card under the line its trigger says
    const last = this.comms.filter((c) => c.tick === this.comms[0]?.tick).map((c) => c.key.slice(c.key.indexOf(':') + 1));
    const debrief = this.deps.words.debrief(this.deps.doc, won ? 'win' : 'lose', side, last);
    const finale = won ? this.deps.finale ?? null : null;
    const allies = alliesOf(this.deps.doc);
    this.deps.view.result({
      ...s, ...(won ? { objectives: wonRows(this.deps.doc.objectives, s.objectives) } : {}), fresh: null, flash: null, timers: [], result: o.result, actComplete: finale, campaignComplete: won ? this.deps.campaignComplete ?? null : null,
      ...(side === null ? {} : { side: sideName(side) }), ...(allies.length === 0 ? {} : { allies }),
      kicker: debrief?.kicker || (won ? 'Mission complete' : 'Mission failed'),
      title: debrief?.title ?? (won ? 'Mission complete' : 'Mission failed'),
      text: debrief?.text ?? '',
      difficulty: DIFFICULTY_LABEL[this.deps.difficulty], time: clockOf(completionSeconds(o.tick)),
    });
  }
}
