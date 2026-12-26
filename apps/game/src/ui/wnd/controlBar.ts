// Owner: WP-D (The original UI and shell). The in-game bar on `ControlBar.wnd` over the side's scheme (plan 5.7), the general's shortcut bar (GenPowersShortcutBar{US,China,GLA}),
// the experience panel (GeneralsExpPoints) and the cameo tooltip (ControlBarPopupDescription). Every number and state comes from the existing models over the sim's answers
// (`buildGrid`, `buildQueue`, `powerReadout`, the power and GLA UI state the bridge carries); clicks go to `UiBridge.actions`, the handlers the HTML bar is given.
// The scheme's background parts are drawn in the `backgroundMarker` window and its foreground parts in `foregroundMarker`, so they sit at EA's place in the window order.
import { healthText } from '../healthText';
import type { UiLayoutV0, UiSchemeV0 } from '@threat-command/packs';
import { buildGrid, buildQueue } from '@threat-command/client/ui/controlBarModel';
import type { BarCell } from '@threat-command/client/ui/controlBarModel';
import type { ImageRef } from '@threat-command/client/ui/atlas';
import type { PromotionCell, PromotionView } from '@threat-command/client/ui/promotionModel';
import type { ShortcutCell } from '@threat-command/client/ui/shortcutBarModel';
import type { TimerRow } from '@threat-command/client/ui/timersModel';
import type { TunnelPanel } from '@threat-command/client/ui/glaModel';
import { PLAYER_COLORS } from '@threat-command/client/ui/skirmishSetup';
import { firstFactionOfFamily, sideInfo } from '@threat-command/client/ui/skirmishChoice';
import { BOTTOM_CENTER, BOTTOM_RIGHT, boxOf } from '@threat-command/client/ui/wnd/layout';
import type { UiAnchor } from '@threat-command/client/ui/wnd/layout';
import type { UiScaleMode } from '@threat-command/client/ui/wnd/layout';
import { CB, COMMAND_BUTTONS, PROMO, QUEUE_BUTTONS, SC, UPGRADE_CAMEOS, indexed } from '@threat-command/client/ui/wnd/roles';
import { SCHEME_BUTTON_OF_ROLE, SCHEME_RECT_OF_ROLE, schemeButton, schemeButtonImage, schemeColor, schemeFor, schemeImage, schemeLayers, schemeSideOf } from '@threat-command/client/ui/wnd/scheme';
import { borderColor, commandGridView, expBarHeight, moneyText, powerBarView, lowPowerNote, powerTiles, queueBadge, queueView, rightHudOf } from '@threat-command/client/ui/wnd/controlBarView';
import { NO_DRAW_ROLES, commandBarGrid, stageOffset, stretchColumn, toggleImageRoles, toggleStage, wideArt, wideArtRange, wideBox, wideCuts, wideShift } from '@threat-command/client/ui/wnd/barLook';
import type { BarStage, WideCuts } from '@threat-command/client/ui/wnd/barLook';
import { passesInput } from '@threat-command/client/ui/wnd/gadgets';
import type { SchemePart } from '@threat-command/client/ui/wnd/scheme';
import { cropSize, refOf } from '@threat-command/client/ui/wnd/images';
import type { ImageCrop } from '@threat-command/client/ui/wnd/images';
import type { CommandButtonView } from '@threat-command/client/ui/wnd/controlBarView';
import { reasonText } from '../controlBar';
import type { UiBridge, UiFrameState } from '../host';
import type { WndArt } from './art';
import { WndLayoutView } from './renderer';
import type { WndWindow } from './renderer';
import type { LayoutId, WndLoader } from './loader';
import { markCanvas } from '../../flight/canvasRegistry';

/** The family of a faction id, for the shortcut bar layout (US, China, GLA). */
export function familyOf(faction: string | null): 'usa' | 'china' | 'gla' {
  const side = schemeSideOf(faction);
  return side.startsWith('China') ? 'china' : side.startsWith('GLA') ? 'gla' : 'usa';
}

/** The local player's faction: the setup's human side when it is a side (the shell draws a Random human's side before the start), else GLA when the side uses no power. */
export function localFaction(state: UiFrameState): string | null {
  const human = state.setup?.slots.find((s) => s.mode === 'human');
  if (human !== undefined && human.side !== 'random') return sideInfo(human.side).faction;
  return state.usesPower === false ? firstFactionOfFamily('gla') : state.skirmishLive ? firstFactionOfFamily('usa') : null;
}

/** The hex colour of a skirmish player: player 1 is the human, players 2... the AIs in slot order (`requestOf`). */
export function playerColor(state: UiFrameState, player: number): string {
  const open = state.setup?.slots.filter((s) => s.mode !== 'closed') ?? [];
  const order = [...open.filter((s) => s.mode === 'human'), ...open.filter((s) => s.mode !== 'human')];
  const slot = order[player - 1];
  const idx = slot?.color ?? (player === 1 ? state.player?.color : undefined);
  return idx === undefined ? '#ffffff' : (PLAYER_COLORS[idx % PLAYER_COLORS.length]?.hex ?? '#ffffff');
}

const BOTTOM_LEFT: UiAnchor = { x: 'left', y: 'bottom' };

type PowerUiState = { shortcuts: ShortcutCell[]; promotion: PromotionView | null; timers: TimerRow[] };
type GlaUiState = { tunnel: TunnelPanel | null };

export class WndControlBar {
  readonly root: HTMLDivElement;
  private bar: WndLayoutView | null = null;
  private shortcut: WndLayoutView | null = null;
  private shortcutFamily: string | null = null;
  private promo: WndLayoutView | null = null;
  private tip: WndLayoutView | null = null;
  private timers: HTMLDivElement;
  private scheme: UiSchemeV0 | null = null;
  private schemeId = '';
  private radarCanvas: HTMLCanvasElement | null = null;
  private art: WndArt | null = null;
  private cells: (BarCell | null)[] = [];
  private views: CommandButtonView[] = [];
  private promoOpen = false;
  private hoverTip: { kind: 'cell'; cell: BarCell } | { kind: 'shortcut'; cell: ShortcutCell } | { kind: 'science'; cell: PromotionCell } | { kind: 'readout'; role: string } | null = null;
  private state: UiFrameState | null = null;
  /** Shown while a skirmish runs and its layout loaded. */
  active = false;
  /** The quit menu (the bar's Options button). */
  onOptions: (() => void) | null = null;
  /** The min-max button's stage (`toggleControlBarStage`): DEFAULT, or LOW with only the bar's top strip on screen. */
  stage: BarStage = 'default';
  private readonly stretchColumns = new Map<string, { left: number; right: number }>();
  private readonly stretchPending = new Set<string>();
  /** The command grid's extent: the window cuts of the widescreen bar (barLook.ts `wideCuts`). */
  private cuts: WideCuts | null = null;

  constructor(parent: HTMLElement, private readonly bridge: UiBridge, private readonly loader: WndLoader, private readonly mode: UiScaleMode) {
    this.root = document.createElement('div');
    this.root.className = 'wnd-bar-layer';
    this.root.hidden = true;
    this.timers = document.createElement('div');
    this.timers.className = 'wnd-timers';
    this.root.append(this.timers);
    parent.append(this.root);
  }

  private layoutOf(id: LayoutId): UiLayoutV0 | null { return this.loader.layout(id); }

  /** Builds the views once the layouts and the art are there. */
  private ensure(art: WndArt): boolean {
    if (this.bar === null) {
      const layout = this.layoutOf('controlbar');
      if (layout === null) return false;
      this.bar = new WndLayoutView(this.root, layout, { mode: this.mode, anchor: BOTTOM_CENTER, art });
      this.bar.root.classList.add('wnd-controlbar');
      // wider than 4:3: the radar side to the screen's left edge, the right HUD to its right edge, the grid centred (barLook.ts `wideBox`)
      const grid = layout.windows.filter((w) => w.role?.startsWith(`${CB.commandButton}[`) === true).map((w) => w.rect);
      this.cuts = wideCuts(grid);
      this.bar.place = (rect, t) => wideBox(rect, t, this.cuts);
      const promoLayout = this.layoutOf('generalsexppoints');
      if (promoLayout !== null) { this.promo = new WndLayoutView(this.root, promoLayout, { mode: this.mode, anchor: BOTTOM_CENTER, art }); this.promo.show(false); }
      // the cameo tooltip sits over the radar (its .wnd rectangle starts at x 0), so it follows the radar to the screen's left edge
      const tipLayout = this.layoutOf('controlbarpopupdescription');
      if (tipLayout !== null) { this.tip = new WndLayoutView(this.root, tipLayout, { mode: this.mode, anchor: BOTTOM_LEFT, art }); this.tip.show(false); this.tip.root.classList.add('wnd-tip'); }
      this.bind();
      this.relayout();
    }
    if (this.art !== art) {
      this.art = art;
      this.bar.setArt(art);
      this.promo?.setArt(art);
      this.tip?.setArt(art);
      this.shortcut?.setArt(art);
    }
    return true;
  }

  private bind(): void {
    const bar = this.bar as WndLayoutView;
    // the context containers the code shows and hides; EA's role-less USER windows of ControlBar.wnd are W3DNoDraw containers [verified]
    for (const w of bar.windows) if (w.role === null && (w.w.gadget === 'user' || w.w.gadget === 'track')) w.noDraw = true;
    for (const role of NO_DRAW_ROLES) { const w = bar.byRole(role); if (w !== null) w.noDraw = true; }
    // the W3DNoDraw panels EA lays under the bar's body (the three nameless USER windows of ControlBar.wnd) are enabled windows without NOINPUT: they take the clicks on the
    // bar's art, so a click there never reaches the world (the window manager gives input to the topmost enabled window under the pointer)
    for (const w of bar.windows) {
      const st = w.w.status;
      if (w.role === null && w.w.gadget === 'user' && w.w.parent !== null && st.includes('enabled') && !passesInput(st) && !st.includes('seeThru')) w.onClick = () => undefined;
    }
    for (const role of [CB.commandWindow, CB.queueWindow, CB.portrait]) bar.byRole(role)?.setHidden(false);
    for (const role of [CB.beacon, CB.underConstruction, CB.oclTimer, CB.observerInfo, CB.observerList]) bar.byRole(role)?.setHidden(true);
    for (let i = 0; i < COMMAND_BUTTONS; i++) {
      const w = bar.byRole(indexed(CB.commandButton, i));
      if (w === null) continue;
      w.overlay = true;
      w.onClick = (button) => { const c = this.cells[i]; if (c !== null && c !== undefined && button === 'left') { if (c.enabled) this.bridge.actions.button(c); } };
      w.onHover = (on) => { const c = this.cells[i]; this.hoverTip = on && c !== null && c !== undefined ? { kind: 'cell', cell: c } : null; this.showTip(); };
    }
    for (let i = 0; i < QUEUE_BUTTONS; i++) {
      const w = bar.byRole(indexed(CB.queueButton, i));
      if (w === null) continue;
      w.overlay = true;
      w.onClick = () => {
        const q = this.state?.selection?.queues[0];
        const e = q?.entries[i];
        if (q !== undefined && e !== undefined) this.bridge.actions.cancelQueue(q.producer, e.id);
      };
    }
    for (let i = 0; i < UPGRADE_CAMEOS; i++) { const w = bar.byRole(indexed(CB.upgradeCameo, i)); if (w !== null) w.overlay = true; }
    const cameo = bar.byRole(CB.cameo);
    if (cameo !== null) cameo.overlay = true;
    // the radar draws into its own canvas (W3DLeftHUDDraw: the radar at the window's rectangle less one pixel each side)
    const radar = bar.byRole(CB.radar);
    if (radar !== null) {
      radar.custom = true;
      const c = markCanvas(document.createElement('canvas'), 'radar');
      c.className = 'wnd-radar';
      c.width = 220; c.height = 200;
      radar.el.append(c);
      this.radarCanvas = c;
      radar.onClick = () => undefined;
    }
    for (const role of [CB.power, CB.generalPoints]) { const w = bar.byRole(role); if (w !== null) { w.custom = true; w.onHover = (on) => { this.hoverTip = on ? { kind: 'readout', role } : null; this.showTip(); }; } }
    const money = bar.byRole(CB.money);
    if (money !== null) money.onHover = (on) => { this.hoverTip = on ? { kind: 'readout', role: CB.money } : null; this.showTip(); };
    // the scheme's own buttons
    const general = bar.byRole(CB.generalButton);
    if (general !== null) general.onClick = () => this.togglePromotion();
    const options = bar.byRole(CB.optionsButton);
    if (options !== null) options.onClick = () => this.onOptions?.();
    for (const role of [CB.idleWorkerButton, CB.beaconButton, CB.chatButton]) { const w = bar.byRole(role); if (w !== null) w.onClick = () => undefined; }
    // the min-max button (ControlBarCallback.cpp:434-437)
    const minMax = bar.byRole(CB.sizeLarge);
    if (minMax !== null) minMax.onClick = (b) => { if (b === 'left') this.toggleStage(); };
    // the experience panel
    if (this.promo !== null) {
      this.promo.byRole(PROMO.close)?.set({});
      const close = this.promo.byRole(PROMO.close);
      if (close !== null) close.onClick = () => this.togglePromotion(false);
      for (const [name, n] of [['promotion.rank1', 4], ['promotion.rank3', 15], ['promotion.rank8', 4]] as const) {
        for (let i = 0; i < n; i++) {
          const w = this.promo.byRole(indexed(name, i));
          if (w === null) continue;
          w.overlay = true;
          w.onClick = () => { const c = this.scienceAt(name, i); if (c !== null && c.enabled) this.bridge.actions.purchaseScience(c.science); };
          w.onHover = (on) => { const c = this.scienceAt(name, i); this.hoverTip = on && c !== null ? { kind: 'science', cell: c } : null; this.showTip(); };
        }
      }
    }
  }

  private ensureShortcut(family: string, art: WndArt): void {
    if (this.shortcutFamily === family) return;
    this.shortcut?.dispose();
    this.shortcut = null;
    this.shortcutFamily = family;
    const id: LayoutId = family === 'china' ? 'genpowersshortcutbarchina' : family === 'gla' ? 'genpowersshortcutbargla' : 'genpowersshortcutbarus';
    const layout = this.layoutOf(id);
    if (layout === null) return;
    this.shortcut = new WndLayoutView(this.root, layout, { mode: this.mode, anchor: BOTTOM_RIGHT, art });
    this.root.insertBefore(this.shortcut.root, this.bar?.root ?? null);
    for (let i = 0; i < SC.count; i++) {
      const w = this.shortcut.byRole(indexed(SC.button, i));
      if (w === null) continue;
      w.overlay = true;
      w.onClick = () => { const c = this.shortcutCells()[i]; if (c !== undefined && c.enabled && c.click.kind === 'power') this.bridge.actions.shortcut(c.click, c.command); };
      w.onHover = (on) => { const c = this.shortcutCells()[i]; this.hoverTip = on && c !== undefined ? { kind: 'shortcut', cell: c } : null; this.showTip(); };
    }
    this.relayout();
  }

  private shortcutCells(): ShortcutCell[] { return (this.state?.power as PowerUiState | undefined)?.shortcuts ?? []; }
  private promotionView(): PromotionView | null { return (this.state?.power as PowerUiState | undefined)?.promotion ?? null; }

  private scienceAt(name: string, i: number): PromotionCell | null {
    const rank = name === 'promotion.rank1' ? 1 : name === 'promotion.rank3' ? 3 : 5;
    const set = this.promotionView()?.sets.find((s) => s.rank === rank);
    return set?.cells[i] ?? null;
  }

  togglePromotion(open?: boolean): void {
    this.promoOpen = open ?? !this.promoOpen;
    this.promo?.show(this.promoOpen && this.active);
  }

  /**
   * The cut column of each side of a scheme part's image (barLook.ts `stretchColumn` over `wideArtRange`: inside the command panel, between the grid's edge and the power
   * meter's), read from its pixels once they are decoded; null until then.
   */
  private stretchColumnsOf(p: SchemePart, crop: ImageCrop, cuts: WideCuts, meter: readonly [number, number, number, number] | null): { left: number; right: number } | null {
    const size = cropSize(crop);
    const range = wideArtRange(p, size.width, cuts, meter);
    const key = `${p.image}|${range.left.join(',')}|${range.right.join(',')}`;
    const have = this.stretchColumns.get(key);
    if (have !== undefined) return have;
    const images = this.art?.images ?? null;
    if (images === null || this.stretchPending.has(key)) return null;
    this.stretchPending.add(key);
    void images.crop(refOf(crop)).then((c) => {
      if (c === null) return;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx === null) return;
      const d = ctx.getImageData(0, 0, c.width, c.height);
      this.stretchColumns.set(key, { left: stretchColumn(d.data, c.width, c.height, range.left[0], range.left[1]), right: stretchColumn(d.data, c.width, c.height, range.right[0], range.right[1]) });
      this.applyScheme(true);
    }).finally(() => this.stretchPending.delete(key));
    return null;
  }

  /** `toggleControlBarStage`: DEFAULT <-> LOW, at once (EA moves the parent with `winSetPosition`; there is no animation on this button). */
  toggleStage(to?: BarStage): void {
    this.stage = to ?? toggleStage(this.stage);
    this.applyStage();
  }

  /** The bar's parent at its stage's place. The whole layout moves, so the scheme's art (which EA draws at the markers' displacement) and every window go with it. */
  private applyStage(): void {
    const bar = this.bar;
    if (bar === null) return;
    const master = bar.byRole(CB.root);
    const dy = stageOffset(this.stage, master?.w.rect[1] ?? 0, bar.layout.creationRes) * bar.t.sy;
    bar.root.style.transform = dy === 0 ? '' : `translateY(${Math.round(dy)}px)`;
    bar.root.dataset.stage = this.stage;
    if (this.stage === 'low') { this.hoverTip = null; this.showTip(); }
  }

  /** Lays the views out for the window size. */
  relayout(): void {
    const screen = { width: window.innerWidth, height: window.innerHeight };
    this.bar?.layoutFor(screen);
    this.promo?.layoutFor(screen);
    this.tip?.layoutFor(screen);
    this.shortcut?.layoutFor(screen);
    this.applyScheme(true);
    this.applyStage();
  }

  get radar(): HTMLCanvasElement | null { return this.radarCanvas; }
  get barView(): WndLayoutView | null { return this.bar; }
  get shortcutView(): WndLayoutView | null { return this.shortcut; }
  get promoView(): WndLayoutView | null { return this.promo; }

  /** The scheme: its background and foreground parts, its button images, and the rectangles it moves the bar's own windows to (`ControlBarScheme::init`). */
  private applyScheme(force = false): void {
    const bar = this.bar;
    const art = this.art;
    if (bar === null || art === null) return;
    const s = this.scheme;
    const id = `${s?.id ?? ''}|${bar.t.sx}|${bar.t.ox}|${bar.t.oy}|${bar.artGen}`;
    if (!force && id === this.schemeId) return;
    this.schemeId = id;
    const t = bar.t;
    const cuts = this.cuts;
    const meter = s?.rects.find((x) => x.role === 'powerBar')?.rect ?? bar.byRole(CB.power)?.w.rect ?? null;
    const place = (marker: string, parts: ReturnType<typeof schemeLayers>['background']): void => {
      const w = bar.byRole(marker);
      if (w === null) return;
      w.custom = true;
      w.el.replaceChildren(...[...w.el.children].filter((c) => (c as HTMLElement).classList.contains('wnd-w')));
      for (const p of parts) {
        // wider than 4:3 (barLook.ts `wideArt`): the part in three pieces at their windows' offsets, the command panel's cut column stretched across the two gaps between them
        const crop = art.crop(p.image);
        const wide = crop !== null && !crop.rotated && cuts !== null && wideShift(t) > 0;
        const columns = wide ? this.stretchColumnsOf(p, crop, cuts, meter) : null;
        if (crop === null || (wide && columns === null)) {
          // the cut columns are read from the pixels once they are decoded (a frame or two): until then the 4:3 art where EA draws it
          const b = boxOf([p.x, p.y, p.width, p.height], t);
          bar.imageAt(w.el, p.image, b.x - w.box.x, b.y - w.box.y, b.width, b.height);
          continue;
        }
        const slices = wideArt(p, cropSize(crop).width, t, wide ? cuts : null, columns);
        slices.forEach((slice, i) => {
          if (slice.box.width <= 0 || slice.box.height <= 0) return;
          const c = bar.imageAt(w.el, slices.length === 1 ? p.image : refOf({ ...crop, x: crop.x + slice.src, width: slice.width }), slice.box.x - w.box.x, slice.box.y - w.box.y, slice.box.width, slice.box.height);
          if (c !== null && slices.length > 1) { c.dataset.wide = i % 2 === 1 ? 'gap' : 'piece'; c.dataset.column = String(slice.src); }
        });
      }
    };
    const layers = s === null ? { background: [], foreground: [] } : schemeLayers(s);
    place(CB.backgroundMarker, layers.background);
    place(CB.foregroundMarker, layers.foreground);
    // the windows the scheme moves and dresses
    for (const [role, rectRole] of Object.entries(SCHEME_RECT_OF_ROLE)) {
      const w = bar.byRole(role);
      const r = s?.rects.find((x) => x.role === rectRole)?.rect;
      if (w === null || r === undefined) continue;
      const b = bar.boxOf(r);
      const parent = w.w.parent === null ? null : bar.windows[w.w.parent];
      w.box = b;
      Object.assign(w.el.style, { left: `${b.x - (parent?.box.x ?? 0)}px`, top: `${b.y - (parent?.box.y ?? 0)}px`, width: `${b.width}px`, height: `${b.height}px` });
    }
    const exp = bar.byRole(CB.expBar);
    if (exp !== null) exp.set({ image: schemeImage(s, 'expBarForeground') });
    bar.repaint();
    // the promotion panel takes the side's PowerPurchaseImage and that image's size (ControlBarScheme.cpp:677-684): its buttons, Done among them, are framed in that art
    const promo = this.promo;
    const panel = promo?.byRole(PROMO.root) ?? null;
    const purchase = schemeImage(s, 'powerPurchase');
    const pc = purchase === null ? null : art.crop(purchase);
    if (promo !== null && panel !== null && pc !== null) {
      const size = cropSize(pc);
      const b = boxOf([panel.w.rect[0], panel.w.rect[1], size.width, size.height], promo.t);
      panel.box = b;
      Object.assign(panel.el.style, { width: `${b.width}px`, height: `${b.height}px` });
      panel.set({ image: purchase });
    }
  }

  /** One frame: the scheme of the local side, then every window from the bridge's state. */
  frame(state: UiFrameState, art: WndArt): void {
    this.state = state;
    const live = state.skirmishLive && art.ready && this.ensure(art);
    if (live !== this.active) {
      this.active = live;
      this.root.hidden = !live;
      if (!live) { this.promo?.show(false); this.tip?.show(false); this.promoOpen = false; }
      if (live && this.radarCanvas !== null) this.bridge.minimap.setCanvas(this.radarCanvas);
      // a new game starts with the bar up (`ControlBarScheme::init` -> `switchControlBarStage(CONTROL_BAR_STAGE_DEFAULT)`)
      if (live) this.toggleStage('default');
      if (!live) { const html = document.getElementById('minimap'); if (html instanceof HTMLCanvasElement) this.bridge.minimap.setCanvas(html); }
    }
    if (!live || this.bar === null) return;
    const faction = localFaction(state);
    const schemes = this.loader.schemes;
    const scheme = schemes === null ? null : schemeFor(schemes, schemeSideOf(faction));
    if (scheme !== this.scheme) { this.scheme = scheme; this.applyScheme(true); }
    this.ensureShortcut(familyOf(faction), art);
    this.drawCommands(state, art);
    this.drawRightHud(state, art);
    this.drawReadouts(state);
    this.drawSchemeButtons(state);
    this.drawShortcuts(state);
    this.drawPromotion();
    this.drawTimers(state);
    this.showTip();
  }

  private drawCommands(state: UiFrameState, art: WndArt): void {
    const bar = this.bar as WndLayoutView;
    const book = art.book;
    this.cells = book === null ? [] : buildGrid(state.selection?.buttons ?? [], book);
    this.views = commandGridView(this.cells, { powers: state.player?.powers ?? [], source: state.selected.values().next().value ?? null, tick: state.tick });
    const tunnel = (state.gla as GlaUiState | undefined)?.tunnel ?? null;
    const occupants = tunnel !== null && tunnel.visible ? tunnel.occupants : [];
    let exitIndex = 0;
    const under = state.selection?.inspect[0];
    const building = under !== undefined && under.construction >= 0 && under.construction < 100 && state.selected.size === 1;
    bar.byRole(CB.commandWindow)?.setHidden(building);
    const uc = bar.byRole(CB.underConstruction);
    uc?.setHidden(!building);
    if (building) {
      bar.byRole(CB.underConstructionText)?.set({ text: `${art.text('CONTROLBAR:UnderConstructionDesc').replace(/%\.?\d*[fd]%?%?/, `${Math.round(under?.construction ?? 0)}%`)}` });
      const cancel = bar.byRole(CB.cancelConstruction);
      const cell = this.cells.find((c) => c?.action === 'dozerConstructCancel') ?? null;
      if (cancel !== null) {
        cancel.setEnabled(cell !== null);
        cancel.set({ text: art.str('CONTROLBAR:CancelConstruction', 'Cancel') });
        cancel.onClick = () => { if (cell !== null) this.bridge.actions.button(cell); };
      }
    }
    const scheme = this.scheme;
    for (let i = 0; i < COMMAND_BUTTONS; i++) {
      const w = bar.byRole(indexed(CB.commandButton, i));
      if (w === null) continue;
      const v = this.views[i] as CommandButtonView;
      const cell = v.cell;
      if (cell === null) { w.setHidden(true); continue; }
      w.setHidden(false);
      let image: ImageRef | null = cell.image;
      let enabled = v.enabled;
      let tip: string | null = null;
      if (cell.action === 'exitContainer' && tunnel !== null && tunnel.visible) {
        // ControlBarStructureInventory: the network's occupants fill the exit slots in entry order
        const o = occupants[exitIndex++];
        if (o !== undefined) {
          image = book?.object(o.template).button ?? image;
          enabled = true;
          tip = o.name;
          w.onClick = () => this.bridge.actions.tunnelExit(o.id);
        } else { enabled = false; w.onClick = null; }
      } else {
        w.onClick = (button) => { if (button === 'left' && cell.enabled) this.bridge.actions.button(cell); };
      }
      w.setEnabled(enabled);
      w.setChecked(v.pushed);
      w.set({
        image, tone: v.tone, clock: v.clock, clockColor: schemeColor(scheme, 'buildUpClock') ?? [0, 0, 0, 160],
        border: borderColor(scheme, v.border), corner: v.count > 1 ? String(v.count) : v.badge, tooltip: tip,
      });
    }
  }

  private drawRightHud(state: UiFrameState, art: WndArt): void {
    const bar = this.bar as WndLayoutView;
    const book = art.book;
    const queue = state.selection?.queues[0];
    const qcells = book === null ? [] : buildQueue(queue, book, (r) => state.art.nameOf(r));
    const mode = rightHudOf(state.selected.size, qcells.length);
    const hud = bar.byRole(CB.rightHud);
    hud?.set({ image: mode === 'logo' ? schemeImage(this.scheme, 'rightHud') : null });
    bar.byRole(CB.queueWindow)?.setHidden(mode !== 'queue');
    bar.byRole(CB.portrait)?.setHidden(mode !== 'portrait');
    const qv = queueView(qcells);
    for (let i = 0; i < QUEUE_BUTTONS; i++) {
      const w = bar.byRole(indexed(CB.queueButton, i));
      if (w === null) continue;
      const q = qv[i];
      const c = q?.cell ?? null;
      const slow = c === null ? '' : lowPowerNote(c, state.player?.brownOut);
      w.setEnabled(c !== null);
      w.set({ image: c === null ? schemeImage(this.scheme, 'queueButton') : (c.image), clock: q?.clock ?? null, clockColor: schemeColor(this.scheme, 'buildUpClock') ?? [0, 0, 0, 160], corner: q === undefined ? null : queueBadge(q), tooltip: c === null ? null : `${c.label}: ${art.str('TOOLTIP:CancelProduction', 'click to cancel')}${(q?.overflow ?? 0) > 0 ? `. ${q?.overflow} more queued behind it` : ''}${slow === '' ? '' : `. ${slow}`}` });
    }
    if (mode !== 'portrait') return;
    this.drawGrid();
    const facts = state.facts;
    const template = facts?.template ?? null;
    const obj = template !== null && book !== null ? book.object(template) : null;
    const info = state.selection?.inspect[0];
    const cameo = bar.byRole(CB.cameo);
    if (cameo !== null) {
      const frac = info !== undefined && info.maxHealth > 0 ? Math.max(0, Math.min(1, info.health / info.maxHealth)) : null;
      cameo.set({ image: (obj?.portrait ?? null), tooltip: this.factsText(state) });
      this.healthBar(cameo, frac);
    }
    // the upgrade cameos: an object's UpgradeCameo1..5, in colour when owned (the sim answers "already owned" on its button), grey otherwise
    const owned = new Set((state.selection?.buttons ?? []).filter((b) => b.upgrade !== null && b.reason === 'alreadyOwned').map((b) => b.upgrade as string));
    const ups = obj?.upgradeCameos ?? [];
    for (let i = 0; i < UPGRADE_CAMEOS; i++) {
      const w = bar.byRole(indexed(CB.upgradeCameo, i));
      if (w === null) continue;
      const id = ups[i];
      const ref = id === undefined || book === null ? null : book.upgrade(id);
      if (ref === null) { w.setHidden(true); continue; }
      w.setHidden(false);
      w.set({ image: ref, tone: owned.has(id as string) ? 'color' : 'grey', tooltip: state.art.nameOf(id as string) });
    }
  }

  /** `W3DCommandBarGridDraw` (W3DControlBar.cpp:466): the selection window's fill inside a border in the scheme's `CommandBarBorderColor`, with lines at a third and two thirds. */
  private drawGrid(): void {
    const w = (this.bar as WndLayoutView).byRole(CB.portrait);
    if (w === null) return;
    w.takeOver();
    const c = schemeColor(this.scheme, 'commandBarBorder') ?? [0, 21, 126, 255];
    const key = JSON.stringify([w.box, c]);
    if (w.el.dataset.grid === key) return;
    w.el.dataset.grid = key;
    w.el.querySelectorAll(':scope > .wnd-grid').forEach((e) => e.remove());
    const fill = w.w.draw.enabled[0]?.color ?? [0, 0, 0, 128];
    const g = document.createElement('div');
    g.className = 'wnd-grid';
    const rgba = (x: readonly number[]): string => `rgba(${x[0]}, ${x[1]}, ${x[2]}, ${((x[3] ?? 255) / 255).toFixed(3)})`;
    g.style.borderColor = rgba(c);
    g.style.backgroundColor = rgba(fill);
    // the four lines are their own elements: a `background` shorthand on the fill used to wipe them out (solar.io: "items within the hud are not outlined")
    for (const l of commandBarGrid(w.box).lines) {
      const line = document.createElement('div');
      line.className = 'wnd-grid-line';
      // in the window's pixels: the grid element's one-pixel border offsets its children
      Object.assign(line.style, { left: `${l.x - 1}px`, top: `${l.y - 1}px`, width: `${l.width}px`, height: `${l.height}px`, backgroundColor: rgba(c) });
      g.append(line);
    }
    w.el.prepend(g);
  }

  /** EA draws health over the unit in the world; the bar shows it as a thin strip under the portrait too (the brief's "selection portrait and health"). */
  private healthBar(w: WndWindow, frac: number | null): void {
    let strip = w.el.querySelector<HTMLDivElement>(':scope > .wnd-health');
    if (frac === null) { strip?.remove(); return; }
    if (strip === null) { strip = document.createElement('div'); strip.className = 'wnd-health'; strip.append(document.createElement('div')); w.el.append(strip); }
    const fill = strip.firstElementChild as HTMLDivElement;
    fill.style.width = `${Math.round(frac * 100)}%`;
    fill.style.background = frac >= 0.5 ? 'rgb(0, 255, 0)' : frac >= 0.25 ? 'rgb(255, 255, 0)' : 'rgb(255, 0, 0)';
  }

  private factsText(state: UiFrameState): string {
    const f = state.facts;
    const info = state.selection?.inspect[0];
    if (f === null || f.count === 0) return '';
    const lines = [f.count > 1 ? `${f.count} selected` : f.name, ...(f.stance !== undefined ? [f.stance] : []), ...(f.count > 1 ? f.breakdown.map(([t, n]) => `${n} x ${t}`) : [])];
    if (info !== undefined) {
      lines.push(healthText(info.health, info.maxHealth));
      if (info.boxes > 0) lines.push(`Carrying ${info.boxes} supply boxes`);
      if (info.passengers.length > 0) lines.push(`${info.passengers.length} passengers`);
      if (info.disabled.length > 0) lines.push(`Disabled: ${info.disabled.join(', ')}`);
    }
    lines.push(...(f.extra ?? []));
    return lines.join('\n');
  }

  private drawReadouts(state: UiFrameState): void {
    const bar = this.bar as WndLayoutView;
    const art = this.art as WndArt;
    const p = state.player;
    bar.byRole(CB.money)?.set({ text: moneyText(p?.money ?? 0, art.str('GUI:ControlBarMoneyDisplay', '$ %d')) });
    // the power meter: hidden for a side with no energy object (GLA)
    const power = bar.byRole(CB.power);
    if (power !== null) {
      const show = state.usesPower !== false;
      power.setHidden(!show);
      if (show && p !== undefined) {
        const needle = art.crop('PowerBarSlider');
        const nw = Math.round((needle?.width ?? 5) * bar.t.sx);
        const nh = Math.round((needle?.height ?? 7) * bar.t.sy);
        const v = powerBarView(power.box.width, p.energyProduction, p.energyConsumption, nw);
        const key = JSON.stringify([v, power.box, bar.artGen]);
        if (power.el.dataset.key !== key) {
          power.el.dataset.key = key;
          power.el.replaceChildren(...[...power.el.children].filter((c) => (c as HTMLElement).classList.contains('wnd-w')));
          const tile = v.color === 'green' ? 'PowerPointG' : v.color === 'yellow' ? 'PowerPointY' : 'PowerPointR';
          const tw = Math.max(1, Math.round((art.crop(tile)?.width ?? 3) * bar.t.sx));
          // EA tiles whole pieces, then one piece clipped at the meter's end (controlBarView.ts `powerTiles`); the window clips too (styles.css), so nothing leaves the slot
          for (const p of powerTiles(v.fill, tw, power.box.width)) {
            if (p.width >= tw) { bar.imageAt(power.el, tile, p.x, 0, tw, power.box.height); continue; }
            const clip = document.createElement('div');
            clip.className = 'wnd-clip';
            Object.assign(clip.style, { left: `${p.x}px`, width: `${p.width}px` });
            bar.imageAt(clip, tile, 0, 0, tw, power.box.height);
            power.el.append(clip);
          }
          if (v.needle !== null) bar.imageAt(power.el, 'PowerBarSlider', v.needle, power.box.height - nh, nw, nh);
        }
      }
    }
    // the general's experience bar
    const exp = bar.byRole(CB.generalPoints);
    const promo = this.promotionView();
    if (exp !== null) {
      const h = expBarHeight(exp.box.height, promo?.fraction ?? 0);
      const key = JSON.stringify([h, exp.box, bar.artGen]);
      if (exp.el.dataset.key !== key) {
        exp.el.dataset.key = key;
        exp.el.replaceChildren(...[...exp.el.children].filter((c) => (c as HTMLElement).classList.contains('wnd-w')));
        if (h > 0) {
          const bot = art.crop('GenExpBarBottom1');
          const top = art.crop('GenExpBarTop1');
          const bh = Math.round((bot?.height ?? 2) * bar.t.sy);
          const th = Math.round((top?.height ?? 2) * bar.t.sy);
          bar.imageAt(exp.el, 'GenExpBar1', 0, exp.box.height - h, exp.box.width, Math.max(0, h - bh));
          bar.imageAt(exp.el, 'GenExpBarBottom1', 0, exp.box.height - bh, exp.box.width, bh);
          bar.imageAt(exp.el, 'GenExpBarTop1', 0, exp.box.height - h - th, exp.box.width, th);
        }
      }
    }
  }

  private drawSchemeButtons(state: UiFrameState): void {
    const bar = this.bar as WndLayoutView;
    const s = this.scheme;
    const promo = this.promotionView();
    for (const [role, button] of Object.entries(SCHEME_BUTTON_OF_ROLE)) {
      const w = bar.byRole(role);
      if (w === null) continue;
      const b = schemeButton(s, button);
      if (role === CB.generalButton) {
        const has = promo !== null;
        w.setHidden(false);
        w.setEnabled(has);
        // ControlBar::getStarImage: with points to spend the button flashes between its enabled and highlighted images every half second of game time
        const flash = (promo?.purchasePoints ?? 0) > 0 && state.tick % 30 > 15;
        const img = !has ? b?.disabled ?? b?.enabled ?? null : flash ? b?.highlighted ?? b?.enabled ?? null : schemeButtonImage(b, w.state);
        w.set({ image: img, tooltip: has ? promo.rankLabel : null });
        continue;
      }
      if (role === CB.sizeLarge) {
        // the min-max toggle: the scheme's "down" art while the bar is up, its "up" art while it is low (`setUpDownImages`)
        const r = toggleImageRoles(this.stage);
        w.set({ image: schemeImage(s, w.state.pushed ? r.pushed : w.state.hover ? r.hover : r.on) ?? schemeButtonImage(b, w.state) });
        continue;
      }
      if (role === CB.uAttack) { w.set({ image: b?.enabled ?? null }); continue; }
      const live = role === CB.optionsButton;
      w.setEnabled(live);
      // the stock schemes name `...I` disabled images some installs lack (SAWorkerI ...): EA would draw nothing; the enabled art greyed keeps the button visible
      const img = schemeButtonImage(b, w.state);
      const art = this.art as WndArt;
      const fallback = !live && (img === null || !art.has(img)) ? b?.enabled ?? null : null;
      w.set({ image: fallback ?? img, tone: fallback !== null ? 'grey' : 'color' });
    }
  }

  private drawShortcuts(state: UiFrameState): void {
    const sc = this.shortcut;
    if (sc === null) return;
    const cells = this.shortcutCells();
    sc.show(cells.length > 0);
    for (let i = 0; i < SC.count; i++) {
      const w = sc.byRole(indexed(SC.button, i));
      const tray = sc.byRole(indexed(SC.slot, i));
      const c = cells[i];
      w?.setHidden(c === undefined);
      tray?.setHidden(c === undefined);
      if (w === null || c === undefined) continue;
      const notReady = !c.readout.ready && c.readout.percent < 100;
      w.setEnabled(c.enabled);
      w.set({ image: c.image, tone: c.state === 'restricted' && !notReady ? 'grey' : 'color', clock: notReady ? c.readout.percent : null, text: null, tooltip: null });
    }
    void state;
  }

  private drawPromotion(): void {
    const p = this.promo;
    const view = this.promotionView();
    if (p === null) return;
    if (view === null) { if (this.promoOpen) this.togglePromotion(false); return; }
    p.show(this.promoOpen);
    if (!this.promoOpen) return;
    const art = this.art as WndArt;
    p.byRole(PROMO.title)?.set({ text: view.rankLabel });
    p.byRole(PROMO.level)?.set({ text: String(view.rank) });
    p.byRole(PROMO.points)?.set({ text: String(view.purchasePoints) });
    p.byRole(PROMO.experience)?.set({ progress: Math.round(view.fraction * 100) });
    for (const [name, n] of [['promotion.rank1', 4], ['promotion.rank3', 15], ['promotion.rank8', 4]] as const) {
      for (let i = 0; i < n; i++) {
        const w = p.byRole(indexed(name, i));
        if (w === null) continue;
        const c = this.scienceAt(name, i);
        w.setHidden(c === null);
        if (c === null) continue;
        w.setEnabled(c.enabled);
        w.setChecked(c.phase === 'owned');
        w.set({ image: c.image, tone: c.phase === 'owned' || c.phase === 'available' ? 'color' : 'grey' });
      }
    }
    void art;
  }

  /** The superweapon countdowns (InGameUI.ini `SuperweaponCountdownPosition` 0.90, 0.01; Arial 10, bold when ready), in each owner's colour. */
  private drawTimers(state: UiFrameState): void {
    const rows = (state.power as PowerUiState | undefined)?.timers ?? [];
    const key = JSON.stringify(rows.map((r) => [r.player, r.label, r.text, r.ready]));
    if (this.timers.dataset.key === key) return;
    this.timers.dataset.key = key;
    const g = this.bar?.growth ?? 1;
    this.timers.style.setProperty('--px', `${((Math.floor(10 * g) * 96) / 72).toFixed(2)}px`);
    this.timers.replaceChildren(...rows.map((r) => {
      const d = document.createElement('div');
      d.className = `wnd-timer${r.ready ? ' ready' : ''}`;
      d.style.color = playerColor(state, r.player);
      d.dataset.source = String(r.source);
      const name = document.createElement('span');
      name.textContent = `${r.label}`;
      const time = document.createElement('span');
      time.textContent = r.text;
      d.append(name, time);
      return d;
    }));
  }

  /** The cameo tooltip (ControlBarPopupDescription.wnd): name with the hotkey, cost, description and why a button is off; it grows upward to fit, at least 102 px tall. */
  private showTip(): void {
    const tip = this.tip;
    if (tip === null) return;
    const h = this.hoverTip;
    if (h === null || !this.active) { tip.show(false); return; }
    const art = this.art as WndArt;
    let name = '';
    let cost = '';
    let desc = '';
    if (h.kind === 'cell') {
      const c = h.cell;
      name = c.label.text;
      if (c.costText !== null) cost = art.str('TOOLTIP:Cost', 'Cost: %d').replace('%d', c.costText);
      else if (c.cost !== null && c.cost > 0) cost = art.str('TOOLTIP:Cost', 'Cost: %d').replace('%d', String(c.cost));
      desc = c.tooltip ?? '';
      const why = c.reason !== null && c.state !== 'active' ? reasonText(c.reason, this.state?.selection?.queues[0]?.maxEntries, c.requires, c.missing, (r) => this.state?.art.nameOf(r) ?? r) : undefined;
      if (why !== undefined) desc = desc === '' ? why : `${desc}\n${why}`;
    } else if (h.kind === 'shortcut') {
      name = h.cell.label.text;
      desc = h.cell.tooltip ?? '';
      cost = h.cell.readout.label;
    } else if (h.kind === 'science') {
      name = h.cell.label.text;
      desc = h.cell.tooltip ?? '';
      if (h.cell.cost !== null) cost = `${h.cell.cost}`;
    } else {
      const p = this.state?.player;
      if (h.role === CB.money) { name = art.str('CONTROLBAR:Money', 'Money'); desc = art.str('CONTROLBAR:MoneyDescription', 'This is the amount of money you have'); }
      else if (h.role === CB.power) { name = art.str('CONTROLBAR:Power', 'Power'); desc = art.str('CONTROLBAR:PowerDescription', 'Current Power: %d \n Required Power: %d').replace('%d', String(p?.energyProduction ?? 0)).replace('%d', String(p?.energyConsumption ?? 0)); }
      else { name = art.str('CONTROLBAR:GeneralsExp', 'Generals Experience'); desc = art.str('CONTROLBAR:GeneralsExpDescription', 'This meter shows how close you are to reaching your next General level'); }
    }
    tip.byRole('tooltip.name')?.set({ text: name });
    const costWin = tip.byRole('tooltip.cost');
    costWin?.setHidden(cost === '');
    costWin?.set({ text: cost });
    tip.byRole('tooltip.description')?.set({ text: desc.replace(/\s*\\n\s*/g, '\n') });
    // ControlBarPopupDescription.cpp:633-683: the parent grows upward by the description's extra height (never under 102 creation pixels), its children keep their place in it
    // and the description grows downward to fill it
    const root = tip.byRole('tooltip');
    const descWin = tip.byRole('tooltip.description');
    if (root !== null && descWin !== null) {
      const t = tip.t;
      const span = descWin.el.querySelector<HTMLElement>('.wnd-text');
      const textH = span === null ? 0 : span.offsetHeight / t.sy;
      const baseH = root.w.rect[3];
      const diff = Math.max(102 - baseH, Math.ceil(textH - descWin.w.rect[3]) + 4);
      const b = boxOf([root.w.rect[0], root.w.rect[1] - diff, root.w.rect[2], baseH + diff], t);
      root.box = b;
      Object.assign(root.el.style, { top: `${b.y}px`, height: `${b.height}px` });
      const d = boxOf([descWin.w.rect[0], descWin.w.rect[1], descWin.w.rect[2], descWin.w.rect[3] + diff], t);
      descWin.el.style.height = `${d.height}px`;
    }
    tip.show(true);
  }

  dispose(): void {
    this.bar?.dispose(); this.promo?.dispose(); this.tip?.dispose(); this.shortcut?.dispose();
    this.root.remove();
  }
}
