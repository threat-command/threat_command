// The Look milestone schemas (docs/plans/milestone-look.md section 6): the twelve new skin documents, rendered from the validator tables, validated against typed samples and refused
// when they break a rule. The JSON Schema files on disk must equal the rendering (set UPDATE_SCHEMAS=1 to rewrite them).
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ENVIRONMENT_SCHEMA_FILES, FX_SCHEMA_FILES, MUSIC_SCHEMA_FILES, UI_LAYOUT_SCHEMA_FILES, VISUAL_STATES_V1_SCHEMA_FILES, PARTICLE_MAX_KEYFRAMES, PARTICLE_PRIORITIES,
  renderEnvironmentSchema, renderFxSchema, renderMusicSchema, renderUiLayoutSchema, renderVisualStatesV1Schema,
  validateAudioLinks, validateDamageFx, validateEnvironment, validateFxLists, validateLod, validateMusic, validateObjectFx, validateParticles, validateUiFonts, validateUiLayout,
  validateUiSchemes,
} from '../src';
import * as S from './lookSamples';

const dir = new URL('../schemas/', import.meta.url);
const groups: [Record<string, unknown>, (f: string) => string][] = [
  [FX_SCHEMA_FILES, renderFxSchema], [ENVIRONMENT_SCHEMA_FILES, renderEnvironmentSchema], [MUSIC_SCHEMA_FILES, renderMusicSchema], [UI_LAYOUT_SCHEMA_FILES, renderUiLayoutSchema],
  [VISUAL_STATES_V1_SCHEMA_FILES, renderVisualStatesV1Schema],
];

describe('the Look schema files are rendered from the validator tables', () => {
  it('there are exactly twelve new schema files beside map-look-v1', () => {
    const names = groups.flatMap(([files]) => Object.keys(files)).sort();
    expect(names).toEqual([
      'audio-links.schema.json', 'damage-fx.schema.json', 'environment.schema.json', 'fx.schema.json', 'lod.schema.json', 'music.schema.json', 'object-fx.schema.json',
      'particles.schema.json', 'ui-fonts.schema.json', 'ui-layout.schema.json', 'ui-schemes.schema.json', 'visual-states-v1.schema.json',
    ]);
  });

  for (const [files, render] of groups) {
    for (const file of Object.keys(files)) {
      it(`${file} on disk equals the rendering (set UPDATE_SCHEMAS=1 to rewrite)`, () => {
        const rendered = render(file);
        if (process.env.UPDATE_SCHEMAS === '1') writeFileSync(new URL(file, dir), rendered);
        expect(JSON.parse(readFileSync(new URL(file, dir), 'utf8'))).toEqual(JSON.parse(rendered));
      });
    }
  }

  it('the schema literals are those the documents carry', () => {
    const lit = (f: string): unknown => JSON.parse(readFileSync(new URL(f, dir), 'utf8')).properties.schema.const;
    expect(lit('particles.schema.json')).toBe('gen.particles/0');
    expect(lit('fx.schema.json')).toBe('gen.fx/0');
    expect(lit('damage-fx.schema.json')).toBe('gen.damage-fx/0');
    expect(lit('object-fx.schema.json')).toBe('gen.object-fx/0');
    expect(lit('visual-states-v1.schema.json')).toBe('gen.visual-states/1');
    expect(lit('environment.schema.json')).toBe('gen.environment/0');
    expect(lit('lod.schema.json')).toBe('gen.lod/0');
    expect(lit('ui-layout.schema.json')).toBe('gen.ui-layout/0');
    expect(lit('ui-schemes.schema.json')).toBe('gen.ui-schemes/0');
    expect(lit('ui-fonts.schema.json')).toBe('gen.ui-fonts/0');
    expect(lit('music.schema.json')).toBe('gen.music/0');
    expect(lit('audio-links.schema.json')).toBe('gen.audio-links/0');
    expect(lit('map-look-v1.schema.json')).toBe('gen.map-look/1');
  });
});

/** A path or message of every error, for compact assertions. */
const paths = (r: { errors: { path: string }[] }): string[] => r.errors.map((e) => e.path);

describe('gen.particles/0', () => {
  it('accepts the sample, and a slave or attached system named in the document', () => {
    expect(validateParticles(S.particles()).ok).toBe(true);
  });
  it('refuses an unknown key, an unknown priority and a ninth key frame; keeps an inverted range, as EA\'s own data has them (VelocityDamping = 0.99 0.98)', () => {
    const unknown: any = S.particles();
    unknown.systems[0].surprise = 1;
    expect(paths(validateParticles(unknown))).toEqual(['$.systems[0].surprise']);
    const prio: any = S.particles();
    prio.systems[0].priority = 'urgent';
    expect(validateParticles(prio).ok).toBe(false);
    const nine: any = S.particles();
    nine.systems[0].alphaKeys = Array.from({ length: PARTICLE_MAX_KEYFRAMES + 1 }, () => ({ range: [0, 1], frame: 0 }));
    expect(paths(validateParticles(nine))).toEqual(['$.systems[0].alphaKeys']);
    const range: any = S.particles();
    range.systems[0].lifetime = [10, 5];
    expect(validateParticles(range).ok).toBe(true);
  });
  it('refuses a velocity or volume that mixes the fields of two kinds, and an unsorted or duplicated id list', () => {
    const mixed: any = S.particles();
    mixed.systems[0].velocity = { kind: 'spherical', speed: [0, 1], radial: [0, 1] };
    expect(validateParticles(mixed).ok).toBe(false);
    const volume: any = S.particles();
    volume.systems[0].volume = { kind: 'sphere' };
    expect(validateParticles(volume).ok).toBe(false);
    const unsorted: any = S.particles();
    unsorted.systems.reverse();
    expect(paths(validateParticles(unsorted))).toEqual(['$.systems[1]']);
    const dup: any = S.particles();
    dup.systems[1].id = 'genericsmoke';
    expect(validateParticles(dup).errors.some((e) => e.message.includes('duplicate'))).toBe(true);
  });
  it('refuses a slave system that is not in the document', () => {
    const d: any = S.particles();
    d.systems[0].slaveSystem = 'Nope';
    expect(paths(validateParticles(d))).toEqual(['$.systems[0].slaveSystem']);
  });
  it('keeps EA\'s priority order (the particle cap removes lower indexes first)', () => {
    expect([...PARTICLE_PRIORITIES]).toEqual(['none', 'weaponExplosion', 'scorchmark', 'dustTrail', 'buildup', 'debrisTrail', 'unitDamageFx', 'deathExplosion', 'semiConstant', 'constant', 'weaponTrail', 'areaEffect', 'critical', 'alwaysRender']);
  });
});

describe('gen.fx/0, gen.damage-fx/0 and gen.object-fx/0', () => {
  it('accept the samples', () => {
    expect(validateFxLists(S.fxLists()).ok).toBe(true);
    expect(validateDamageFx(S.damageFx()).ok).toBe(true);
    expect(validateObjectFx(S.objectFx()).ok).toBe(true);
  });
  it('refuse an unknown nugget type, an extra key on a nugget and a view shake the engine lacks', () => {
    const type: any = S.fxLists();
    type.lists[0].nuggets.push({ type: 'explode', radius: 1 });
    expect(validateFxLists(type).ok).toBe(false);
    const extra: any = S.fxLists();
    extra.lists[0].nuggets[1].volume = 3;
    expect(validateFxLists(extra).ok).toBe(false);
    const shake: any = S.fxLists();
    shake.lists[0].nuggets[2].shake = 'earthquake';
    expect(validateFxLists(shake).ok).toBe(false);
  });
  it('keep a repeated damage-fx row (the rows are replayed in order) and refuse an unsorted weapon list', () => {
    const row: any = S.damageFx();
    row.templates[0].rows.push({ ...row.templates[0].rows[0] });
    expect(validateDamageFx(row).ok).toBe(true);
    const weapons: any = S.objectFx();
    weapons.weapons.push({ ...weapons.weapons[0], weapon: 'zh.AAA' });
    expect(paths(validateObjectFx(weapons))).toEqual(['$.weapons[1]']);
  });
});

describe('gen.environment/0 and gen.lod/0', () => {
  it('accept the samples', () => {
    expect(validateEnvironment(S.environment()).ok).toBe(true);
    expect(validateLod(S.lod()).ok).toBe(true);
  });
  it('refuse a lighting mode that is neither map nor studio, and a snow box that is not positive', () => {
    const mode: any = S.environment();
    mode.lighting = 'sun';
    expect(validateEnvironment(mode).ok).toBe(false);
    const box: any = S.environment();
    box.snow.boxDimensions = 0;
    expect(paths(validateEnvironment(box))).toEqual(['$.snow.boxDimensions']);
  });
  it('refuse presets out of order, two presets or four, and opaque track edges above the track edges', () => {
    const order: any = S.lod();
    order.presets.reverse();
    expect(validateLod(order).ok).toBe(false);
    const two: any = S.lod();
    two.presets.pop();
    expect(validateLod(two).ok).toBe(false);
    const edges: any = S.lod();
    edges.presets[0].maxTankTrackOpaqueEdges = 999;
    expect(paths(validateLod(edges))).toEqual(['$.presets[0].maxTankTrackOpaqueEdges']);
  });
});

describe('gen.ui-layout/0, gen.ui-schemes/0 and gen.ui-fonts/0', () => {
  it('accept the samples', () => {
    expect(validateUiLayout(S.uiLayout()).ok).toBe(true);
    expect(validateUiSchemes(S.uiSchemes()).ok).toBe(true);
    expect(validateUiFonts(S.uiFonts()).ok).toBe(true);
  });
  it('refuse a window whose parent comes after it, a duplicate window name and two windows with one role', () => {
    const parent: any = S.uiLayout();
    parent.windows[1].parent = 3;
    expect(paths(validateUiLayout(parent))).toEqual(['$.windows[1].parent']);
    const dup: any = S.uiLayout();
    dup.windows[2].name = 'controlbar.wnd:buttoncommand01';
    expect(validateUiLayout(dup).errors.some((e) => e.message.includes('duplicate window'))).toBe(true);
    const role: any = S.uiLayout();
    role.windows[2].role = 'commandButton[0]';
    expect(paths(validateUiLayout(role))).toEqual(['$.windows[2].role']);
  });
  it('refuse draw data that is not nine entries, a channel above 255 and a data block on the wrong gadget', () => {
    const slots: any = S.uiLayout();
    slots.windows[1].draw.enabled.pop();
    expect(validateUiLayout(slots).ok).toBe(false);
    const hot: any = S.uiLayout();
    hot.windows[1].textColors.enabled.color[0] = 256;
    expect(validateUiLayout(hot).ok).toBe(false);
    const gadget: any = S.uiLayout();
    gadget.windows[3].gadget = 'button';
    expect(paths(validateUiLayout(gadget))).toEqual(['$.windows[3].data']);
  });
  it('refuse a scheme role the engine does not know and a duplicated role', () => {
    const role: any = S.uiSchemes();
    role.schemes[0].images[0].role = 'logo';
    expect(validateUiSchemes(role).ok).toBe(false);
    const dup: any = S.uiSchemes();
    dup.schemes[0].colors.push({ ...dup.schemes[0].colors[0] });
    expect(paths(validateUiSchemes(dup))).toEqual(['$.schemes[0].colors[1]']);
  });
  it('refuse a font listed twice', () => {
    const f: any = S.uiFonts();
    f.fonts.push({ ...f.fonts[0], face: 'arial' });
    expect(paths(validateUiFonts(f))).toEqual(['$.fonts[2]']);
  });
});

describe('gen.music/0 and gen.audio-links/0', () => {
  it('accept the samples', () => {
    expect(validateMusic(S.music()).ok).toBe(true);
    expect(validateAudioLinks(S.audioLinks()).ok).toBe(true);
  });
  it('refuse a condition or action kind the 9 script kinds do not include', () => {
    const cond: any = S.music();
    cond.programs[1].groups[0].scripts[0].conditions[0].push({ kind: 'playerPowerLevel', level: 3 });
    expect(validateMusic(cond).ok).toBe(false);
    const act: any = S.music();
    act.programs[1].groups[0].scripts[0].actions.push({ kind: 'playSound', event: 'x' });
    expect(validateMusic(act).ok).toBe(false);
  });
  it('refuse a track a script, a completion condition or a screen names but the document lacks, and a missing flag on a track with no file', () => {
    const track: any = S.music();
    track.programs[1].groups[0].scripts[0].actions[0].track = 'Game_China_01';
    expect(paths(validateMusic(track))).toEqual(['$.programs[1].groups[0].scripts[0].actions[0].track']);
    const done: any = S.music();
    done.programs[1].groups[0].scripts[1].conditions[0][0].track = 'Nope';
    expect(paths(validateMusic(done))).toEqual(['$.programs[1].groups[0].scripts[1].conditions[0][0].track']);
    const screen: any = S.music();
    screen.screens[0].scoreTrack = 'Nope';
    expect(paths(validateMusic(screen))).toEqual(['$.screens[0].scoreTrack']);
    const file: any = S.music();
    file.tracks[0].missing = true;
    expect(paths(validateMusic(file))).toEqual(['$.tracks[0].missing']);
  });
  it('refuse a duplicate cue key on one object', () => {
    const d: any = S.audioLinks();
    d.objects[0].voices.push({ key: 'select', event: 'Other' });
    expect(paths(validateAudioLinks(d))).toEqual(['$.objects[0].voices[2].key']);
  });
});
