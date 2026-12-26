// Forge's status bar (plan 7 item 39): the faction filter and a hint on the left; Selected, Modified and History (undo steps) on the right.
import type { Shell } from './shell';
import { fill, h } from './dom';

export class StatusBar {
  readonly el: HTMLElement;
  constructor(private readonly app: Shell) {
    this.el = h('div', { class: 'md-status', role: 'status', 'aria-live': 'off' });
  }

  update(): void {
    const { app } = this;
    fill(this.el,
      h('div', {}, h('span', { 'data-act': 'status-filter', text: app.filterLabel() }), h('span', { class: 'md-hint', text: 'Check units → Bulk Edit · double-click a cell for a single edit · Reset puts a unit back to default' })),
      h('div', {},
        h('span', {}, 'Selected ', h('b', { 'data-act': 'status-selected', text: String(app.ui.selected.size) })),
        h('span', {}, 'Modified ', h('b', { class: 'accent', 'data-act': 'status-modified', text: String(app.s.modifiedCount) })),
        h('span', {}, 'History ', h('b', { 'data-act': 'status-history', text: String(app.s.undoDepth) }))));
  }
}
