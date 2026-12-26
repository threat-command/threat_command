// The map library's model (MK-9, docs/plans/maps-2050.md 5.3 "Map library" and section 7): the tabs, which cards each shows, the actions a card offers, and its plain-language
// lines. Pure, so Node tests pin what each tab allows (a core map is never renamed or deleted; export, import and backup say why when they are off).
import type { EditorState, LibraryCard } from '../api';

export type LibraryTab = LibraryCard['tab'];

export const TABS: readonly { id: LibraryTab; label: string; empty: string }[] = [
  { id: 'core', label: 'Core maps', empty: 'This build has no core maps.' },
  { id: 'mine', label: 'My maps', empty: 'No maps of your own yet. Save a map, import a .tcmap or restore a backup and it appears here.' },
  { id: 'drafts', label: 'Drafts', empty: 'No drafts. While a map has unsaved changes the editor keeps a draft every 30 seconds.' },
  { id: 'trash', label: 'Trash', empty: 'The trash is empty. Deleted maps stay here for 7 days.' },
];

export const TRASH_DAYS = 7;

/** The size classes of the generator and the editor (MAP-Q1), with their playable extent in world units. */
export const SIZES: readonly { id: 'S' | 'M' | 'L' | 'XL'; label: string; extent: number; cells: number }[] = [
  { id: 'S', label: 'Small', extent: 2000, cells: 200 },
  { id: 'M', label: 'Medium', extent: 2800, cells: 280 },
  { id: 'L', label: 'Large', extent: 3600, cells: 360 },
  { id: 'XL', label: 'Huge', extent: 4800, cells: 480 },
];

export const sizeLabel = (id: string | null): string => {
  const s = SIZES.find((x) => x.id === id);
  return s === undefined ? (id === null || id === 'custom' ? 'Custom size' : id) : `${s.label} ${s.extent.toLocaleString('en-US')}`;
};

export type CardAction = 'open' | 'duplicate' | 'rename' | 'export' | 'delete' | 'restore';

export interface ActionView { act: CardAction; label: string; enabled: boolean; reason: string; danger?: boolean }

/** What a card offers. Core maps open as a copy and are never renamed or deleted; a map in the trash is restored or deleted for good; export is off, with its reason, only in a build without the map share codec. */
export function cardActions(card: Pick<LibraryCard, 'tab'>, share: EditorState['share'], writable: boolean): { primary: ActionView; more: ActionView[] } {
  const ro = writable ? '' : 'This storage is read-only.';
  const exp: ActionView = { act: 'export', label: 'Export .tcmap', enabled: share.available, reason: share.available ? '' : share.reason };
  switch (card.tab) {
    case 'core': return { primary: { act: 'open', label: 'Open a copy', enabled: true, reason: '' }, more: [{ act: 'duplicate', label: 'Copy to My maps', enabled: writable, reason: ro }] };
    case 'mine': return {
      primary: { act: 'open', label: 'Open', enabled: true, reason: '' },
      more: [
        { act: 'duplicate', label: 'Make a copy', enabled: writable, reason: ro }, { act: 'rename', label: 'Rename', enabled: writable, reason: ro }, exp,
        { act: 'delete', label: 'Move to trash', enabled: writable, reason: ro, danger: true },
      ],
    };
    case 'drafts': return { primary: { act: 'open', label: 'Open', enabled: true, reason: '' }, more: [{ act: 'delete', label: 'Discard draft', enabled: writable, reason: ro, danger: true }] };
    case 'trash': return { primary: { act: 'restore', label: 'Restore', enabled: writable, reason: ro }, more: [{ act: 'delete', label: 'Delete forever', enabled: writable, reason: ro, danger: true }] };
  }
}

export function cardsFor(cards: readonly LibraryCard[], tab: LibraryTab): LibraryCard[] { return cards.filter((c) => c.tab === tab); }

export function tabCounts(cards: readonly LibraryCard[]): Record<LibraryTab, number> {
  const out: Record<LibraryTab, number> = { core: 0, mine: 0, drafts: 0, trash: 0 };
  for (const c of cards) out[c.tab]++;
  return out;
}

const DAY = 24 * 3600 * 1000;

/** "today 14:02", "yesterday", "3 days ago", or a date. */
export function when(iso: string | null, now: number): string {
  if (iso === null) return '';
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const d = new Date(t);
  const today = new Date(now);
  const sameDay = d.toDateString() === today.toDateString();
  if (sameDay) return `today ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const days = Math.floor((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / DAY);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** A card's two lines under its title: what the map is, and where it stands. */
export function cardLines(card: LibraryCard, now: number): { what: string; state: string } {
  const what = [card.players === null ? null : `${card.players} ${card.players === 1 ? 'player' : 'players'}`, card.size === null ? null : sizeLabel(card.size)].filter((x) => x !== null).join(' · ');
  let state = '';
  switch (card.tab) {
    case 'core': state = card.generated === true ? 'Core map, generated' : 'Core map'; break;
    case 'mine': state = card.updatedAt === null ? 'Saved' : `Saved ${when(card.updatedAt, now)}`; break;
    case 'drafts': state = card.updatedAt === null ? 'Autosaved' : `Autosaved ${when(card.updatedAt, now)}`; break;
    case 'trash': {
      const t = card.updatedAt === null ? NaN : Date.parse(card.updatedAt);
      const left = Number.isNaN(t) ? null : Math.max(0, Math.ceil((t + TRASH_DAYS * DAY - now) / DAY));
      state = `Deleted ${when(card.updatedAt, now)}${left === null ? '' : `, removed in ${left} ${left === 1 ? 'day' : 'days'}`}`;
      break;
    }
  }
  return { what, state };
}
