// `ThingTemplate::isEquivalentTo` (GLA milestone phase 0; EA `ThingTemplate.cpp:1480-1520`): two templates count as ONE type when they are the same template, when one was reskinned
// from the other (or both from the same parent), or when one is a build variation of the other (the Technical and its three chassis). The AI's `countOf`, a structure's prerequisites and
// `maxSimultaneousOfType` all count by this rule. It is a function of the content, not a method of `SimContent`, because hand-built test content has no such field.
// Plan 5.1 calls it `content.isEquivalent(a, b)`; this is that function. Pure.

import type { SimContent, TemplateDef } from '../contracts';

type Lookup = Pick<SimContent, 'template'>;

/** True when templates `a` and `b` (ids) are equivalent in EA's sense. An unknown id is equivalent only to itself. */
export function isEquivalentTemplate(content: Lookup, a: string, b: string): boolean {
  if (a === b) return true;
  const ta = content.template(a);
  const tb = content.template(b);
  if (ta === undefined || tb === undefined) return false;
  return equivalentDefs(ta, tb);
}

/** The same test on resolved templates. */
export function equivalentDefs(a: TemplateDef, b: TemplateDef): boolean {
  if (a.id === b.id) return true;
  // reskinned from the other, or both from the same parent (EA `m_reskinnedFrom`)
  const ra = a.reskinnedFrom ?? null;
  const rb = b.reskinnedFrom ?? null;
  if (ra !== null && ra === b.id) return true;
  if (rb !== null && rb === a.id) return true;
  if (ra !== null && ra === rb) return true;
  // a build variation of the other, either way round
  if (a.buildVariations?.includes(b.id) === true) return true;
  if (b.buildVariations?.includes(a.id) === true) return true;
  return false;
}
