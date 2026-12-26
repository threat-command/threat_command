// The AI debug overlay (`?debug=ai`, Milestone 6 plan 7.4 item 6): each computer player's escalation counters, flags, timers, wave, teams and next build, as the
// sim's `aiDebug` query reports them. A view of null (no controller on that player) says so.
import type { AiDebugView } from '@threat-command/sim';

export class AiDebugPanel {
  readonly root: HTMLElement;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('pre');
    this.root.className = 'panel aidebug';
    this.root.id = 'ai-debug';
    this.root.hidden = true;
    parent.append(this.root);
  }

  render(views: ReadonlyMap<number, AiDebugView | null>, tick: number): void {
    const lines: string[] = [`AI debug @ tick ${tick} (${(tick / 30).toFixed(0)} s)`];
    for (const [player, v] of [...views].sort((a, b) => a[0] - b[0])) {
      if (v === null) { lines.push(`player ${player}: no AI controller`); continue; }
      lines.push(`player ${player} (${v.difficulty}) wave ${v.wave} next build: ${v.nextBuild ?? '-'}`);
      lines.push('  counters ' + (v.counters.map((c) => `${c.name}=${c.value}`).join(' ') || '-'));
      lines.push('  flags ' + (v.flags.filter((f) => f.value).map((f) => f.name).join(' ') || '-'));
      lines.push('  timers ' + (v.timers.map((t) => `${t.name}:${Math.round(t.ticksLeft / 30)}s`).join(' ') || '-'));
      lines.push('  teams ' + (v.teams.map((t) => `${t.name}#${t.instance} ${t.state} (${t.members})`).join(', ') || '-'));
      if (v.unsupportedKinds.length > 0) lines.push('  unsupported kinds: ' + v.unsupportedKinds.join(', '));
    }
    this.root.textContent = lines.join('\n');
    this.root.hidden = false;
  }

  hide(): void { this.root.hidden = true; }
}
