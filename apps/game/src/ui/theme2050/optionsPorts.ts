// The 2050 options screen's values through the App's existing ports (WP-4F): the same options the Zero Hour path's menu reads and applies (`ui/wnd/shell.ts` renderOptions and
// acceptOptions), with the same rules: volumes 0..100 on screen and 0..1 in the audio player; Detail and Resolution only out of a game (EA disables them in one); everything is
// applied on Accept, nothing before. Pure over the ports, so a test hands in fakes.
import { lodFor } from '@threat-command/client/look/params';
import { OPTION_DEFAULTS, alternateMouseDefault } from '@threat-command/client/ui/optionsModel';
import type { OptionValues } from '@threat-command/client/ui/optionsModel';
import type { UiBridge } from '../host';
import '../wnd/ports';

export type OptionPorts = Pick<UiBridge, 'audio' | 'look' | 'camera' | 'options' | 'quality' | 'mods' | 'keys' | 'colors'>;

/** The render sizes the screen offers ('' is the window); the 21:9 ones too, for the wide screens solar.io plays on. */
export const RESOLUTIONS: readonly { id: string; label: string }[] = [
  { id: '', label: 'Window size' }, { id: '1920x1080', label: '1920 × 1080' }, { id: '2560x1080', label: '2560 × 1080 (21:9)' }, { id: '2560x1440', label: '2560 × 1440' },
  { id: '3440x1440', label: '3440 × 1440 (21:9)' }, { id: '3840x2160', label: '3840 × 2160 (4K)' },
];

/** What is in force now. */
export function readOptions(p: OptionPorts): OptionValues {
  const kept = p.options?.get();
  const lod = p.look?.getLod().id;
  const vol = (k: 'music' | 'sound' | 'voice'): number => Math.round((p.audio?.getVolume(k) ?? OPTION_DEFAULTS[k] / 100) * 100);
  return {
    music: vol('music'), sound: vol('sound'), voice: vol('voice'),
    wasd: p.camera?.getWasd() ?? OPTION_DEFAULTS.wasd,
    detail: lod === 'low' || lod === 'medium' || lod === 'high' ? lod : OPTION_DEFAULTS.detail,
    gamma: kept?.gamma ?? OPTION_DEFAULTS.gamma, scroll: kept?.scroll ?? OPTION_DEFAULTS.scroll,
    retaliation: kept?.retaliation ?? OPTION_DEFAULTS.retaliation, doubleClickGuard: kept?.doubleClickGuard ?? OPTION_DEFAULTS.doubleClickGuard,
    alternateMouse: kept?.alternateMouse ?? alternateMouseDefault('2050'), // the 2050 screen: the app's effective value, else that game's default
    res: kept?.res ?? OPTION_DEFAULTS.res,
    adaptiveQuality: p.quality?.get() ?? OPTION_DEFAULTS.adaptiveQuality,
  };
}

/** Accept: every value applied and kept. Detail and Resolution only when `inGame` is false. Returns the resolution that was in force before, when it changed (the screen may offer it back). */
export function applyOptions(p: OptionPorts, o: OptionValues, inGame: boolean): { previousRes: string | null } {
  p.audio?.setVolume('music', o.music / 100);
  p.audio?.setVolume('sound', o.sound / 100);
  p.audio?.setVolume('voice', o.voice / 100);
  p.camera?.setWasd(o.wasd);
  p.quality?.set(o.adaptiveQuality);
  p.options?.apply({ scroll: o.scroll, gamma: o.gamma, retaliation: o.retaliation, doubleClickGuard: o.doubleClickGuard, alternateMouse: o.alternateMouse });
  if (inGame) return { previousRes: null };
  if (p.look !== undefined && p.look.getLod().id !== o.detail) p.look.setLod(lodFor(o.detail, null));
  const before = p.options?.get().res ?? '';
  if (p.options !== undefined && o.res !== before) { p.options.setResolution(o.res); return { previousRes: before }; }
  return { previousRes: null };
}
