// Owner: WP-D (The original UI and shell). The skin documents the `.wnd` UI draws from, read once through the bridge's data port: the layouts (`gen.ui-layout/0`), the control
// bar and shell schemes (`gen.ui-schemes/0`), the fonts (`gen.ui-fonts/0`) and the detail presets (`gen.lod/0`). An older pack without them answers null, and the screen that
// needs one keeps today's HTML view.
import type { LodV0, UiFontsV0, UiLayoutV0, UiSchemesV0 } from '@threat-command/packs';
import { patchLayout } from '@threat-command/client/ui/wnd/layoutPatch';
import { OPTIONS_LAYOUT_PATCH } from '@threat-command/client/ui/shellModel';
import type { WndDataPort } from './ports';

/** The layouts the skirmish loop uses (decision L-S7). */
export const LAYOUT_IDS = [
  'controlbar', 'genpowersshortcutbarus', 'genpowersshortcutbarchina', 'genpowersshortcutbargla', 'generalsexppoints', 'controlbarpopupdescription',
  'blankwindow', 'mainmenu', 'skirmishgameoptionsmenu', 'skirmishmapselectmenu', 'optionsmenu', 'multiplayerloadscreen', 'scorescreen', 'quitmenu', 'messagebox', 'quitmessagebox',
  'victorious', 'defeat', 'localdefeat',
  // save and load (docs/plans/save-load.md section 8): the quit menu's popup and the main menu's screen
  'popupsaveload', 'saveload',
] as const;
export type LayoutId = (typeof LAYOUT_IDS)[number];

/** The layout as the shell uses it: the options menu with MOD-D3's window patch applied to a COPY of its window list (the skin document the data port caches is not touched). */
export function layoutForShell(id: string, layout: UiLayoutV0): UiLayoutV0 {
  return id === 'optionsmenu' ? { ...layout, windows: patchLayout(layout.windows, OPTIONS_LAYOUT_PATCH) } : layout;
}

const isLayout = (v: unknown): v is UiLayoutV0 => typeof v === 'object' && v !== null && (v as { schema?: unknown }).schema === 'gen.ui-layout/0' && Array.isArray((v as { windows?: unknown }).windows);

export class WndLoader {
  private readonly layouts = new Map<string, UiLayoutV0 | null>();
  private pending: Promise<void> | null = null;
  schemes: UiSchemesV0 | null = null;
  fonts: UiFontsV0 | null = null;
  lod: LodV0 | null = null;
  loaded = false;
  error: string | null = null;

  constructor(private readonly data: WndDataPort | undefined) {}

  layout(id: LayoutId): UiLayoutV0 | null { return this.layouts.get(id) ?? null; }

  /** Loads everything once the game data is open (`skinDoc` answers null before it); safe to call every frame. */
  load(): Promise<void> {
    if (this.loaded || this.data === undefined) return Promise.resolve();
    if (this.pending !== null) return this.pending;
    const data = this.data;
    this.pending = (async () => {
      try {
        const first = await data.skinDoc('uiLayout', 'controlbar');
        if (!isLayout(first)) return; // data not open yet (or a pack without layouts): try again later
        this.layouts.set('controlbar', first);
        await Promise.all(LAYOUT_IDS.filter((id) => id !== 'controlbar').map(async (id) => {
          const doc = await data.skinDoc('uiLayout', id);
          this.layouts.set(id, isLayout(doc) ? layoutForShell(id, doc) : null);
        }));
        this.schemes = (await data.skinDoc('uiSchemes')) as UiSchemesV0 | null;
        this.fonts = (await data.skinDoc('uiFonts')) as UiFontsV0 | null;
        this.lod = (await data.skinDoc('lod')) as LodV0 | null;
        this.loaded = true;
        this.error = null; // an earlier try before the data was open
      } catch (e) {
        this.error = e instanceof Error ? e.message : String(e);
      } finally {
        this.pending = null;
      }
    })();
    return this.pending;
  }
}
