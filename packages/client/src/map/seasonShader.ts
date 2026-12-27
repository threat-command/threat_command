// The seasons in the ground shaders (look/season.ts has the numbers): what is spliced into the terrain's and the roads' fragment shaders of a map with a season. A summer map gets none of it,
// so its shader source, and every Zero Hour map's, is the text it was before there were seasons (tests/map/seasonShader.test.ts).
//
// The terrain hands `seasonGround` the ground's own colour before any light is on it: the season changes what the ground is made of, and the vertex light, the cloud shadows and the sun's
// shadows then fall on snow and leaves as they fall on grass.
import type { SeasonId } from '../look/season';

/** The pieces the terrain shader takes; every one empty in summer. */
export interface TerrainSeasonGlsl {
  vertexDecl: string; vertexMain: string; decl: string; functions: string;
  /** In `layerSample`: the layer's own take. */ layer: string;
  /** In `heightBlend` and after a plain blend of weight `a`. */ blendT: string; blendA: string;
  /** After the base layer; after the relief light; before the vertex light. */ base: string; relief: string; ground: string;
}

const NONE: TerrainSeasonGlsl = { vertexDecl: '', vertexMain: '', decl: '', functions: '', layer: '', blendT: '', blendA: '', base: '', relief: '', ground: '' };

const DECL = `
in float vUp;                      // the up part of the ground's normal: 1 level, 0 a wall
uniform sampler2D seasonMask;      // r: how much stands over this ground (tree crowns): leaves lie there, snow does not
uniform vec2 seasonWorld;          // the playable size in world units, what the mask covers
uniform vec3 seasonLevels;         // the map's low and high ground (world heights) and how strongly winter tells them apart (look/season.ts, groundLevels)
float sLayer = 0.0;                // the take (look/season.ts) of the layer sampled last
float sTake = 0.0;                 // the take of the blended ground
float sHgt = 0.5;                  // the relief's height at this point
`;

/** Snow: white with a little blue in it and never full white, so a pale unit still stands out by its light side and its shadow. */
const WINTER = `
vec3 seasonGround(vec3 col, vec2 w) {
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  float green = clamp((col.g - max(col.r * 0.98, col.b)) * 10.0, 0.0, 1.0);
  col = mix(col, lum * vec3(1.20, 1.02, 0.74), green * 0.9);              // dead grass
  col = mix(col, lum * vec3(0.96, 0.95, 0.96), 0.4);                      // frozen ground has less colour
  float big = valueNoise(w / 170.0 + 9.0);
  float mid = valueNoise(w / 38.0 + 3.0);
  float small = valueNoise(w / 8.0 + 27.0);
  float over = texture(seasonMask, clamp(w / seasonWorld, 0.0, 1.0)).r;
  float want = sTake + (big - 0.5) * 0.26 + (mid - 0.5) * 0.24 + (small - 0.5) * 0.18 - (sHgt - 0.5) * 0.45 - over * 0.34;
  // height: low ground lies under thinner, bluer snow with more of the frozen ground through it; the high ground keeps the full white
  float low = seasonLevels.z * (1.0 - smoothstep(mix(seasonLevels.x, seasonLevels.y, 0.3), mix(seasonLevels.x, seasonLevels.y, 0.85), vWorld.z));
  want -= low * 0.24;
  float steep = 1.0 - smoothstep(0.66, 0.90, vUp + (small - 0.5) * 0.08); // a cliff face, with a ragged edge
  vec3 rock = vec3(0.21, 0.19, 0.18) * (0.55 + lum * 0.9) * (0.75 + 0.5 * valueNoise(w / vec2(3.0, 11.0) + 57.0));
  want -= steep * 0.95;                                                    // steep ground sheds its snow
  float cover = smoothstep(0.32, 0.62, want);
  vec2 s = envSun.xy * 4.0;
  float drift = valueNoise((w - s) / 22.0) - valueNoise((w + s) / 22.0) + (valueNoise((w - s * 3.0) / 74.0) - valueNoise((w + s * 3.0) / 74.0)) * 0.5;
  // the small lumps of the snow's surface, lit from the same side; gone where one is smaller than a couple of pixels
  vec2 px = max(abs(dFdx(w)), abs(dFdy(w)));
  float close = 1.0 - smoothstep(0.7, 2.4, max(px.x, px.y));
  vec2 wind = w + (vec2(mid, small) - 0.5) * 9.0;
  float lumps = (valueNoise((wind - s * 0.22) / vec2(5.0, 7.5)) - valueNoise((wind + s * 0.22) / vec2(5.0, 7.5))) * close;
  vec3 snow = vec3(0.86, 0.895, 0.94) * (1.0 + clamp(drift, -0.5, 0.5) * 0.24 + lumps * 0.17 + (valueNoise(w / 1.1 + 13.0) - 0.5) * 0.05 * close + (big - 0.5) * 0.06);
  snow *= mix(vec3(1.0), vec3(0.71, 0.76, 0.85), low);
  return mix(mix(col, snow, cover), rock, steep * 0.92);                   // and shows dark bare rock
}
`;

const AUTUMN = `
vec3 seasonGround(vec3 col, vec2 w) {
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  float green = clamp((col.g - max(col.r * 0.94, col.b)) * 9.0, 0.0, 1.0);
  float big = valueNoise(w / 150.0 + 5.0);
  float mid = valueNoise(w / 34.0 + 71.0);
  float t = clamp(big * 0.7 + mid * 0.5 - 0.1, 0.0, 1.0);
  vec3 turned = t < 0.5 ? mix(vec3(1.02, 1.04, 0.44), vec3(1.40, 1.10, 0.46), t * 2.0) : mix(vec3(1.40, 1.10, 0.46), vec3(1.42, 0.92, 0.50), t * 2.0 - 1.0);
  col = mix(col, lum * turned * 1.12, green * 0.92);
  float over = texture(seasonMask, clamp(w / seasonWorld, 0.0, 1.0)).r;
  float want = clamp(max(sTake, 0.0) * (0.30 + 0.5 * mid) + over * 0.95, 0.0, 1.0) * smoothstep(0.55, 0.85, vUp);
  vec2 px = max(abs(dFdx(w)), abs(dFdy(w)));
  // desert ground (a take under 0) has no leaves to lie on it: its low scrub turns instead, in ragged mats over broad patches
  float patches = valueNoise(w / 92.0 + 21.0) * 0.64 + valueNoise(w / 25.0 + 43.0) * 0.36;
  float scrub = smoothstep(0.34, 0.66, patches) * clamp(-sTake, 0.0, 1.0) * smoothstep(0.62, 0.86, vUp);
  if (scrub > 0.01) {
    vec2 m = mat2(0.82, 0.57, -0.57, 0.82) * w;
    vec2 l = mat2(0.82, 0.57, -0.57, 0.82) * envSun.xy;
    float far = smoothstep(0.9, 2.6, max(px.x, px.y));
    float n = valueNoise(m / 4.6) * 0.62 + valueNoise(m / 1.7 + 31.0) * 0.38;
    float lit = valueNoise((m - l * 0.9) / 3.0 + 5.0) - valueNoise((m + l * 0.9) / 3.0 + 5.0);
    float mat = smoothstep(0.47, 0.63, n + (scrub - 0.55) * 0.42);
    float kind = valueNoise(m / 13.0 + 61.0);
    vec3 tone = kind < 0.5 ? mix(vec3(0.44, 0.17, 0.09), vec3(0.60, 0.29, 0.10), kind * 2.0) : mix(vec3(0.60, 0.29, 0.10), vec3(0.74, 0.50, 0.18), kind * 2.0 - 1.0);
    vec3 scrubbed = mix(mix(col, lum * vec3(1.22, 0.88, 0.50), 0.45) * (1.0 - 0.12 * mat), tone * (0.92 + clamp(lit, -0.4, 0.4) * 0.9) * (0.72 + lum * 0.5), mat * 0.86);
    col = mix(mix(col, scrubbed, min(1.0, scrub * 1.6)), mix(col, vec3(0.56, 0.31, 0.12), scrub * 0.6), far);
  }
  // single leaves near the camera; where one is smaller than a pixel they are their mean colour
  float near = 1.0 - smoothstep(0.5, 1.6, max(px.x, px.y));
  vec2 q = w / 1.5;
  float r1 = hash21(floor(q));
  float r2 = hash21(floor(q) + 37.0);
  float leaf = step(1.0 - want * 0.75, r1) * (1.0 - smoothstep(0.30, 0.46, length(fract(q) - 0.5)));
  vec3 one = r2 < 0.4 ? vec3(0.66, 0.36, 0.10) : r2 < 0.75 ? vec3(0.76, 0.54, 0.16) : vec3(0.52, 0.20, 0.09);
  vec3 many = mix(vec3(0.60, 0.40, 0.13), vec3(0.62, 0.30, 0.10), mid);
  col = mix(col, many * (0.62 + 0.55 * lum * 2.0), want * mix(0.62, 0.30, near));
  return mix(col, one * (0.7 + 0.5 * r2), leaf * near);
}
`;

// ---- the roads ----

/**
 * What a season lays on a road, spliced before its light: snow blown over it in thin drifts and packed along its edges (the crown stays clear, so a road is a dark ribbon on the white), or
 * leaves gathered at the kerbs. `edge` is 0 in the road's middle and 1 where its picture ends. `noise` is a road's own copy of the terrain shader's, which it does not share a source with.
 */
const ROAD_NOISE = `
float roadHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float roadNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), f.x), mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;
const ROAD_GROUND: Readonly<Record<Exclude<SeasonId, 'summer'>, string>> = {
  winter: `
vec3 seasonRoad(vec3 col, vec2 w, float a) {
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, lum * vec3(0.94, 0.97, 1.02), 0.55);
  float want = 0.16 + (roadNoise(w / 46.0 + 5.0) - 0.5) * 0.45 + (roadNoise(w / 9.0) - 0.5) * 0.30 + (1.0 - smoothstep(0.35, 0.98, a)) * 0.55;
  return mix(col, vec3(0.80, 0.84, 0.895), smoothstep(0.30, 0.62, want) * 0.8);
}
`,
  autumn: `
vec3 seasonRoad(vec3 col, vec2 w, float a) {
  float want = 0.05 + (roadNoise(w / 40.0 + 5.0) - 0.45) * 0.5 + (roadNoise(w / 7.0) - 0.5) * 0.35 + (1.0 - smoothstep(0.45, 0.98, a)) * 0.35;
  return mix(col, vec3(0.50, 0.31, 0.12), smoothstep(0.16, 0.55, want) * 0.55);
}
`,
};
/** The road shader's pieces: its functions and the line that calls them; both empty in summer. */
export function roadSeasonGlsl(season: SeasonId): { functions: string; ground: string } {
  return season === 'summer' ? { functions: '', ground: '' } : { functions: ROAD_NOISE + ROAD_GROUND[season], ground: '  t.rgb = seasonRoad(t.rgb, vWorld.xy, t.a);\n' };
}

const SPLICE: TerrainSeasonGlsl = {
  vertexDecl: 'out float vUp;\n', vertexMain: '  vUp = color.a;\n', decl: DECL, functions: '',
  layer: '  sLayer = info.w;\n', blendT: '  sTake = mix(sTake, sLayer, t);\n', blendA: ' sTake = mix(sTake, sLayer, a);', base: ' sTake = sLayer;', relief: '    sHgt = hgt;\n',
  ground: '  col = seasonGround(col, vWorld.xy);\n',
};

export function terrainSeasonGlsl(season: SeasonId): TerrainSeasonGlsl {
  if (season === 'summer') return NONE;
  return { ...SPLICE, functions: season === 'winter' ? WINTER : AUTUMN };
}
