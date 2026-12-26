// The colour of explosion debris, with no Babylon in it. EA draws a debris piece from the model of the object that died (its own texture, lit like any model, in the owner's house
// colour); where a piece has no model of its own here it is a plain chunk, and a chunk must never read as a hole: it is the dead object's owner colour mixed with scorched metal, lit, and
// lifted by an emissive share so its shaded side is not black. The variant shifts the brightness per piece so a burst is not one flat colour.
export interface DebrisColors { diffuse: [number, number, number]; emissive: [number, number, number] }

const METAL: [number, number, number] = [0.46, 0.44, 0.42];

/** Hex `#rrggbb` to 0..1 channels; null for anything else. */
export function hexToRgb(hex: string | null): [number, number, number] | null {
  if (hex === null) return null;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (m === null) return null;
  const n = parseInt(m[1] as string, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Perceived brightness of a colour. */
export const luma = (c: readonly [number, number, number]): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** The chunk colours for an object owned by `ownerHex` (null: not known), for piece `variant` (any integer). */
export function debrisColors(ownerHex: string | null, variant: number): DebrisColors {
  const owner = hexToRgb(ownerHex);
  const shade = 0.78 + 0.32 * ((((variant * 2654435761) >>> 0) % 1000) / 1000);
  const base = owner === null ? METAL : ([0, 1, 2].map((i) => METAL[i]! * 0.5 + (owner[i] as number) * 0.5) as [number, number, number]);
  const diffuse = base.map((v) => Math.min(1, v * shade)) as [number, number, number];
  // never darker than a quarter, however dark the owner colour is
  const lift = Math.max(0, 0.26 - luma(diffuse));
  return { diffuse: diffuse.map((v) => Math.min(1, v + lift)) as [number, number, number], emissive: diffuse.map((v) => v * 0.3) as [number, number, number] };
}
