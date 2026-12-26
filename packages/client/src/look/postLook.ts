// The 2050 post-processing stack and its shared colour grade (the cinematic look track): one flag, six slices, three candidate grades.
//
//   (no flag)                   the 2050 default (solar.io, 2026-12-05, "clarity only"): sharpen, anisotropic filtering and contact shading, no colour grade (2050 game only: the callers check that)
//   ?grade=warm|steel|neutral   adds that colour grade to the default (opt-in; warm when the value is unknown)
//   ?postlook=proof             the whole stack: bloom, grade, vignette, grain, AO, sharpen, aniso
//   ?postlook=off               none of it: the frame is what it was before the stack existed
//   ?look=-postBloom,-postGrade,-postVignette,-postGrain,-postAO,-postContact,-postDof     switches one slice off alone, as every look subsystem
//
// What each slice is, honestly named:
//   postBloom     a glow from the brightest parts of the finished frame (muzzle flashes, explosions, emissive lights), drawn at a quarter of the size; it is dimmed by the shroud
//   postGrade     a filmic-STYLE curve on the display colours (the scene target is LDR, so this is not HDR tone mapping) and the grade below: lift/gamma/gain, saturation, split tone
//   postVignette  a soft darkening towards the corners
//   postGrain     fine film grain, a new pattern 24 times a second (still for reduced motion)
//   postAO        the occlusion of the terrain's own relief (valleys, cliff feet, river banks) read from the terrain depth map the shroud already draws; units and buildings are not in it
//   postContact   contact shading: soft darkening where buildings, trees, vehicles and units meet the ground and where a wall meets the ground, read from a second depth map of everything standing (apps/game contactDepth in shroudLayer.ts). Only the lowest few metres of a thing and the ground round it are shaded, so a unit's own colours are not dulled; the colour grade is not involved
//   postSharpen   contrast-adaptive sharpening (AMD CAS style) of the finished frame, in the same composite; `?sharpen=<0..1>` sets the strength (0.35 when absent). It is the clarity slice: models and ground read crisp at RTS zoom, most on the rungs that render below the screen's pixels
//   postAniso     anisotropic filtering raised to the GPU's best up to 16x on every scene texture (the ground array was 8x, the models' textures the engine default 4x); no memory, a little texture bandwidth
//   postDof       reserved: the 2050 game has one camera (the play camera) and no menu or briefing camera, so there is nothing for it to act on
// Pure: a query string in, the answer out; no Babylon and no DOM, so it is tested in Node.
import type { LookSubsystemId } from './contracts';
import { parseLookParam } from './params';

export type PostSlice = 'bloom' | 'grade' | 'vignette' | 'grain' | 'ao' | 'contact' | 'dof' | 'sharpen' | 'aniso';
export const POST_SLICES: readonly PostSlice[] = ['bloom', 'grade', 'vignette', 'grain', 'ao', 'contact', 'dof', 'sharpen', 'aniso'];
export const POST_SLICE_ID: Readonly<Record<PostSlice, LookSubsystemId>> = {
  bloom: 'postBloom', grade: 'postGrade', vignette: 'postVignette', grain: 'postGrain', ao: 'postAO', contact: 'postContact', dof: 'postDof', sharpen: 'postSharpen', aniso: 'postAniso',
};

export type GradeId = 'warm' | 'steel' | 'neutral';
export const GRADE_IDS: readonly GradeId[] = ['warm', 'steel', 'neutral'];
export const DEFAULT_GRADE: GradeId = 'warm';

type Rgb = readonly [number, number, number];

/**
 * One colour grade, applied in the composite shader to display colours (0..1) after the filmic curve. No lookup texture: every term is a handful of numbers.
 * The order in the shader is: gain (the white balance), lift, gamma, split tone, saturation.
 */
export interface Grade {
  readonly id: GradeId;
  readonly label: string;
  /** How much of the filmic curve replaces the plain colour (0 none, 1 all of it). */
  readonly filmic: number;
  /** Per-channel multiplier: the white balance and the overall exposure. */
  readonly gain: Rgb;
  /** Added to the shadows (fades out towards white). */
  readonly lift: Rgb;
  /** Per-channel gamma: above 1 brightens the midtones. */
  readonly gamma: Rgb;
  /** Added to the shadows and to the highlights by their weight (the split tone). */
  readonly shadowTint: Rgb;
  readonly highlightTint: Rgb;
  /** 1 leaves the colour's saturation; below it pulls towards grey. Kept near 1 so the players' colours stay readable. */
  readonly saturation: number;
}

export const GRADES: Readonly<Record<GradeId, Grade>> = {
  // warm dusty: golden highlights, brown-violet shadows, a touch of the sat pulled out so the ground reads dust
  warm: { id: 'warm', label: 'warm dusty', filmic: 0.2, gain: [1.03, 1.0, 0.95], lift: [0.008, 0.005, 0.003], gamma: [1.0, 1.0, 1.01], shadowTint: [0.012, 0.004, 0.006], highlightTint: [0.008, 0.004, -0.004], saturation: 0.98 },
  // cold steel: blue-grey shadows, cool highlights, desaturated greens
  steel: { id: 'steel', label: 'cold steel', filmic: 0.25, gain: [0.97, 1.0, 1.05], lift: [0.003, 0.007, 0.015], gamma: [1.0, 1.0, 0.99], shadowTint: [-0.004, 0.008, 0.022], highlightTint: [-0.004, 0.002, 0.008], saturation: 0.92 },
  // overcast neutral: no white-balance shift (an even lift), flat soft light, slightly lower saturation
  neutral: { id: 'neutral', label: 'overcast neutral', filmic: 0.15, gain: [1.0, 1.0, 1.0], lift: [0.008, 0.008, 0.01], gamma: [1.0, 1.0, 1.0], shadowTint: [0.0, 0.003, 0.008], highlightTint: [0.0, 0.0, 0.0], saturation: 0.95 },
};

/** The numbers of the other slices, one place so the shader and the tests agree. */
export const POST_TUNING = {
  /** Bloom: the brightest channel above which light spills, the width of the soft edge of that, and the weight added back. */
  bloom: { threshold: 0.9, knee: 0.08, strength: 1.1 },
  /** Vignette: how much the corners are darkened (at the corner of a 16:9 frame). */
  vignette: 0.3,
  /** Grain: the amplitude in display levels (0..1). */
  grain: 0.01,
  /** Ambient occlusion of the terrain relief: the radius in half-resolution depth texels and the darkening at full occlusion. */
  ao: { radiusTexels: 3, strength: 0.45 },
  /**
   * Contact shading of what stands on the ground: the world radius (units) a shade reaches, the darkening at full occlusion, and the height above the ground (units) over which a surface's own
   * shading fades out (full below `fadeFrom`, none above `fadeTo`), so a wall is darkest at its foot and a unit's hull and turret keep their colour.
   */
  contact: { radius: 18, strength: 0.7, fadeFrom: 1.0, fadeTo: 9.0 },
} as const;

/** `off`: nothing; `clarity`: the default (sharpen, aniso, and the grade only when `?grade=` asks for it); `proof`: every slice. */
export type PostMode = 'off' | 'clarity' | 'proof';
/** The slices the default (clarity) mode turns on. */
export const CLARITY_SLICES: readonly PostSlice[] = ['sharpen', 'aniso', 'contact'];

export interface PostLook {
  readonly mode: PostMode;
  /** `?postlook=proof` is present (every slice on unless `?look=` turns it off). */
  readonly proof: boolean;
  has(slice: PostSlice): boolean;
  readonly grade: Grade;
  /** `?sharpen=` clamped to 0..1 (DEFAULT_SHARPEN when absent or not a number). */
  readonly sharpen: number;
}

export const DEFAULT_SHARPEN = 0.35;
/** The anisotropy asked of the scene's textures (the engine clamps it to what the GPU offers). */
export const ANISO_LEVEL = 16;

export function parsePostLook(search: string): PostLook {
  const params = new URLSearchParams(search);
  const flag = params.get('postlook');
  const mode: PostMode = flag === 'proof' ? 'proof' : flag === 'off' ? 'off' : 'clarity';
  const proof = mode === 'proof';
  const off = parseLookParam(params.get('look')).off;
  const asked = params.get('grade');
  const gradeAsked = asked !== null;
  const grade = GRADES[GRADE_IDS.find((g) => g === asked) ?? DEFAULT_GRADE];
  const raw = params.get('sharpen');
  const n = raw === null || raw.trim() === '' ? NaN : Number(raw);
  const sharpen = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : DEFAULT_SHARPEN;
  const inMode = (slice: PostSlice): boolean =>
    mode === 'proof' || (mode === 'clarity' && (CLARITY_SLICES.includes(slice) || (slice === 'grade' && gradeAsked)));
  return { mode, proof, has: (slice) => inMode(slice) && !off.has(POST_SLICE_ID[slice]), grade, sharpen };
}

/** The look of the page's own address (a page with no `location`, a test, has no stack). */
export function postLookFromLocation(): PostLook {
  return parsePostLook(typeof location === 'undefined' ? '' : location.search);
}

/** What the quality rung allows of the stack (`QualityLevel.post*`). The grade, vignette and filmic curve are ALU in a pass that exists anyway, so every rung has them. */
export interface PostRung { readonly bloom: boolean; readonly grain: boolean; readonly ao: boolean; readonly contact: boolean }

/** The stack as the shader and the pass chain take it: the slices of the page's address that the rung also allows. */
export interface PostPlan {
  readonly grade: Grade;
  readonly bloom: boolean;
  readonly gradeOn: boolean;
  readonly vignette: boolean;
  readonly grain: boolean;
  readonly ao: boolean;
  /** Contact shading of props, buildings and units (a second depth pass of everything standing). */
  readonly contact: boolean;
  /** Strength of the sharpening, 0 when the slice is off. */
  readonly sharpen: number;
}

/** Null when nothing of the stack is on (the shroud pass is then exactly what it was). */
export function planPost(look: PostLook, rung: PostRung): PostPlan | null {
  const plan: PostPlan = {
    grade: look.grade,
    bloom: look.has('bloom') && rung.bloom,
    gradeOn: look.has('grade'),
    vignette: look.has('vignette'),
    grain: look.has('grain') && rung.grain,
    ao: look.has('ao') && rung.ao,
    contact: look.has('contact') && rung.contact,
    sharpen: look.has('sharpen') ? look.sharpen : 0,
  };
  return plan.bloom || plan.gradeOn || plan.vignette || plan.grain || plan.ao || plan.contact || plan.sharpen > 0 ? plan : null;
}
