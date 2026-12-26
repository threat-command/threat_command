// Owner: WP-B (Models in motion, shadows, special draws and road junctions). `Shadow`, `ShadowSizeX/Y`, `ShadowOffsetX/Y`, `ShadowTexture` of an object as `shadow` of a v1 document
// (SHADOW_VOLUME 1,314, SHADOW_DECAL 310, NONE 490 in stock). EA reads them in ThingTemplate.cpp (the fields) and `ThingTemplate::validate` (the default texture: "shadow" for a sphere or
// a cylinder, "shadows" for a box).
import type { ObjectShadowV1, ShadowTypeV1 } from '@threat-command/packs';
import { textureKey } from '../../convert/textures';
import { real, text } from './fields';
import type { Fields } from './fields';

/** `Shadow = SHADOW_DECAL SHADOW_DIRECTIONAL_PROJECTION` is a bit string: the set of flags decides the type. */
export function shadowTypeOf(value: string | null): ShadowTypeV1 {
  if (value === null) return 'none';
  const flags = new Set(value.toUpperCase().split(/\s+/).filter((t) => t !== ''));
  if (flags.has('SHADOW_VOLUME')) return 'volume';
  if (flags.has('SHADOW_ALPHA_DECAL')) return 'alphaDecal';
  if (flags.has('SHADOW_ADDITIVE_DECAL')) return 'additiveDecal';
  if (flags.has('SHADOW_DIRECTIONAL_PROJECTION') || flags.has('SHADOW_PROJECTION')) return 'projection';
  if (flags.has('SHADOW_DECAL')) return flags.has('SHADOW_DYNAMIC_PROJECTION') ? 'dynamicDecal' : 'decal';
  return 'none';
}

/** `fields` are the object's resolved fields by lowercase name. `geometry` is its `Geometry` value (BOX, CYLINDER, SPHERE), for the default decal texture. */
export function buildShadow(fields: Fields): ObjectShadowV1 {
  const type = shadowTypeOf(text(fields, 'Shadow'));
  if (type === 'none') return { type: 'none', size: [0, 0], offset: [0, 0], texture: null };
  const named = text(fields, 'ShadowTexture');
  const geometry = (text(fields, 'Geometry') ?? 'BOX').toUpperCase();
  const name = named ?? (geometry === 'SPHERE' || geometry === 'CYLINDER' ? 'shadow' : 'shadows');
  return {
    type,
    size: [real(fields, 'ShadowSizeX', 0), real(fields, 'ShadowSizeY', 0)],
    offset: [real(fields, 'ShadowOffsetX', 0), real(fields, 'ShadowOffsetY', 0)],
    // a volume shadow has no picture
    texture: type === 'volume' ? null : `textures/${textureKey(name)}.png`,
  };
}
