// Owner: render. Where a self-centred pulse power draws its ring (the Argent Hush's silence, docs/components/silence.md). The sim's `specialPowerFired` for the pulse carries no point
// (the power has no target): the ring goes on the source as the viewer last saw it, as wide as the power's own radius from the ruleset. A viewer who does not see the source draws
// nothing (the event is public; the snapshot decides what the viewer may see). Pure.

type RulesLike = Record<string, { entries?: unknown[] } | undefined>;

/** Power id to the reach of its pulse: every object component of type `silence` with a power and a radius (the Hush: `u2050.Ability_HushPulse`, 200). Empty for a ruleset with none. */
export function pulseRadii(rules: RulesLike): Map<string, number> {
  const out = new Map<string, number>();
  for (const o of (rules['objects']?.entries ?? []) as { components?: { type: string; config: { specialPower?: string | null; radius?: number } }[] }[]) {
    for (const c of o.components ?? []) {
      if (c.type !== 'silence' || c.config.specialPower == null || !(typeof c.config.radius === 'number' && c.config.radius > 0)) continue;
      out.set(c.config.specialPower, c.config.radius);
    }
  }
  return out;
}

export interface PulseRing { x: number; y: number; radius: number }

/** The ring a `specialPowerFired` asks for: a pulse power with no point or target, centred on its source where the viewer sees it; null for every other power, or a source out of sight. */
export function pulseRingFor(
  e: { power: string; source: number; pos?: { x: number; y: number }; target?: number },
  radii: ReadonlyMap<string, number>,
  sourceAt: (id: number) => { x: number; y: number } | undefined,
): PulseRing | null {
  const radius = radii.get(e.power);
  if (radius === undefined || e.pos !== undefined || e.target !== undefined) return null;
  const at = sourceAt(e.source);
  return at === undefined ? null : { x: at.x, y: at.y, radius };
}
