// The 2050 veteran markers' art (overlayRules `vetMarkerFor`): the approved Battle flag (Kiln, Fray) and Plates (Argent, Null Directive), as PNGs at 1x, 2x and 3x, bundled with
// the client. The SVG beside each is its source. Each file is fetched the first time a marker of it is drawn.
import { vetMarkerFile, type VetMarker } from '@threat-command/client/render/overlayRules';

const FILES = import.meta.glob('./vetmarks/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

/** The URL of a marker's picture at a density, or null if the file is missing from the build. */
export function vetMarkerUrl(m: Pick<VetMarker, 'art' | 'rank'>, density: 1 | 2 | 3): string | null {
  return FILES[`./vetmarks/${vetMarkerFile(m, density)}`] ?? null;
}
