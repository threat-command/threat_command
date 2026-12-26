// Synthetic Audio Library catalogues (gen.audio-library/1) and matching synthetic WAV files, for tests and browser QA.
// Nothing here is third-party audio: every sound is synthesised from the same envelope its waveform is computed from.
// `audio-library.json` next to this file is `makeCatalog(64)`; regenerate it with
//   npx tsx apps/viewer/tests/fixtures/audioLibraryFixture.ts catalog 64 apps/viewer/tests/fixtures/audio-library.json
// A QA library (catalogue + WAVs, kept out of the repo):
//   npx tsx apps/viewer/tests/fixtures/audioLibraryFixture.ts qa 2847 <scratch dir>   -> <dir>/catalog.json, <dir>/lib/...

interface Recipe { category: string; subcategory: string; source: string; dir: string; stem: string; dur: [number, number]; shape: Shape; tags: string[]; labels: string[] }
type Shape = 'burst' | 'whoosh' | 'sweep' | 'boom' | 'hum' | 'rotor' | 'steps' | 'beep' | 'speech';

const SOURCES = [
  { id: 'kenney-scifi', name: 'Kenney Sci-fi Sounds', url: 'https://kenney.nl/assets/sci-fi-sounds', licence: 'CC0', credit: null, shippable: true },
  { id: 'kenney-impact', name: 'Kenney Impact Sounds', url: 'https://kenney.nl/assets/impact-sounds', licence: 'CC0', credit: null, shippable: true },
  { id: 'oga-firearms', name: 'OGA Free Firearm Sound Library', url: 'https://opengameart.org/content/the-free-firearm-sound-library', licence: 'CC0', credit: null, shippable: true },
  { id: 'oga-helicopter', name: 'OGA Helicopter Sounds', url: 'https://opengameart.org/', licence: 'CC0', credit: null, shippable: true },
  { id: 'sonniss-gdc-2019', name: 'Sonniss GDC 2019 Bundle', url: 'https://sonniss.com/gameaudiogdc', licence: 'Sonniss GDC licence', credit: 'Sonniss', shippable: false },
  { id: 'synth-2050', name: 'Threat Command synth', url: null, licence: 'Project (MIT)', credit: null, shippable: true },
  { id: 'voices-2050', name: 'Threat Command 2050 voices', url: null, licence: 'Fish Audio terms', credit: 'Fish Audio', shippable: false },
];

const CATEGORIES = [
  { id: 'weapon-gun', label: 'Weapons · Gun', kind: 'sfx', subcategories: [{ id: 'rifle', label: 'Rifle' }, { id: 'machine-gun', label: 'Machine gun' }, { id: 'cannon', label: 'Cannon' }, { id: 'pistol', label: 'Pistol' }] },
  { id: 'weapon-rocket', label: 'Weapons · Rocket', kind: 'sfx', subcategories: [{ id: 'launch', label: 'Launch' }, { id: 'missile', label: 'Missile flight' }] },
  { id: 'weapon-energy', label: 'Weapons · Energy', kind: 'sfx', subcategories: [{ id: 'laser', label: 'Laser' }, { id: 'plasma', label: 'Plasma' }, { id: 'railgun', label: 'Railgun' }] },
  { id: 'explosion', label: 'Explosions', kind: 'sfx', subcategories: [{ id: 'small', label: 'Small' }, { id: 'large', label: 'Large' }, { id: 'debris', label: 'Debris' }] },
  { id: 'impact', label: 'Impacts', kind: 'sfx', subcategories: [{ id: 'metal', label: 'Metal' }, { id: 'ground', label: 'Ground' }, { id: 'ricochet', label: 'Ricochet' }] },
  { id: 'movement-people', label: 'People · Movement', kind: 'sfx', subcategories: [{ id: 'footsteps', label: 'Footsteps' }, { id: 'gear', label: 'Gear and armour' }] },
  { id: 'movement-vehicle', label: 'Vehicles · Movement', kind: 'sfx', subcategories: [{ id: 'engine', label: 'Engine' }, { id: 'tracks', label: 'Tracks' }, { id: 'hover', label: 'Hover' }] },
  { id: 'movement-air', label: 'Aircraft · Helicopter & plane', kind: 'sfx', subcategories: [{ id: 'helicopter', label: 'Helicopter' }, { id: 'jet', label: 'Jet' }, { id: 'drone', label: 'Drone' }] },
  { id: 'interface', label: 'Interface', kind: 'sfx', subcategories: [{ id: 'click', label: 'Click' }, { id: 'alert', label: 'Alert' }] },
  { id: 'voice-unit', label: 'Unit voices', kind: 'voice', subcategories: [{ id: 'select', label: 'Select' }, { id: 'move', label: 'Move' }, { id: 'attack', label: 'Attack' }, { id: 'create', label: 'Create' }] },
];

const SFX: Recipe[] = [
  { category: 'weapon-gun', subcategory: 'rifle', source: 'oga-firearms', dir: 'sound-library/oga-firearms/files/Prepared SFX Library/SKS', stem: 'U_', dur: [0.25, 0.6], shape: 'burst', tags: ['rifle', 'single shot'], labels: ['gunshot', 'rifle'] },
  { category: 'weapon-gun', subcategory: 'machine-gun', source: 'oga-firearms', dir: 'sound-library/oga-firearms/files/Prepared SFX Library/M249', stem: 'B_', dur: [0.8, 1.6], shape: 'burst', tags: ['automatic', 'burst'], labels: ['machine gun', 'gunshot'] },
  { category: 'weapon-gun', subcategory: 'cannon', source: 'sonniss-gdc-2019', dir: 'sound-library/sonniss-gdc-2019/files/Tank Cannon', stem: 'TankCannon_', dur: [1.2, 2.4], shape: 'boom', tags: ['tank', 'heavy'], labels: ['artillery fire', 'explosion'] },
  { category: 'weapon-rocket', subcategory: 'launch', source: 'synth-2050', dir: 'threat-command-audio/sfx-2050/rocket', stem: 'rocket_launch_', dur: [0.8, 1.5], shape: 'whoosh', tags: ['rocket', 'launch'], labels: ['rocket launch', 'whoosh'] },
  { category: 'weapon-rocket', subcategory: 'missile', source: 'synth-2050', dir: 'threat-command-audio/sfx-2050/missile', stem: 'missile_flight_', dur: [1.4, 2.2], shape: 'whoosh', tags: ['missile', 'loop'], labels: ['missile', 'jet engine'] },
  { category: 'weapon-energy', subcategory: 'laser', source: 'kenney-scifi', dir: 'sound-library/kenney/files/sci-fi/Audio', stem: 'laserLarge_', dur: [0.3, 0.7], shape: 'sweep', tags: ['laser', 'short'], labels: ['laser blast', 'sci-fi zap'] },
  { category: 'weapon-energy', subcategory: 'laser', source: 'kenney-scifi', dir: 'sound-library/kenney/files/sci-fi/Audio', stem: 'laserRetro_', dur: [0.2, 0.5], shape: 'sweep', tags: ['laser', 'retro'], labels: ['laser blast', 'beep'] },
  { category: 'weapon-energy', subcategory: 'plasma', source: 'synth-2050', dir: 'threat-command-audio/sfx-2050/plasma', stem: 'plasma_bolt_', dur: [0.4, 0.9], shape: 'sweep', tags: ['plasma'], labels: ['sci-fi zap', 'electric'] },
  { category: 'explosion', subcategory: 'large', source: 'sonniss-gdc-2019', dir: 'sound-library/sonniss-gdc-2019/files/Explosions', stem: 'Explosion_Large_', dur: [1.6, 3.0], shape: 'boom', tags: ['explosion', 'heavy', 'tail'], labels: ['explosion', 'thunder'] },
  { category: 'explosion', subcategory: 'small', source: 'kenney-scifi', dir: 'sound-library/kenney/files/sci-fi/Audio', stem: 'explosionCrunch_', dur: [0.6, 1.2], shape: 'boom', tags: ['explosion', 'crunch'], labels: ['explosion', 'crash'] },
  { category: 'impact', subcategory: 'metal', source: 'kenney-impact', dir: 'sound-library/kenney/files/impact/Audio', stem: 'impactMetal_heavy_', dur: [0.2, 0.6], shape: 'burst', tags: ['metal', 'hit'], labels: ['metal clang', 'impact'] },
  { category: 'impact', subcategory: 'ricochet', source: 'synth-2050', dir: 'threat-command-audio/sfx-2050/ricochet', stem: 'ricochet_', dur: [0.3, 0.6], shape: 'sweep', tags: ['ricochet', 'bullet'], labels: ['ricochet', 'whistle'] },
  { category: 'movement-people', subcategory: 'footsteps', source: 'kenney-impact', dir: 'sound-library/kenney/files/impact/Audio', stem: 'footstep_concrete_', dur: [0.8, 1.4], shape: 'steps', tags: ['footsteps', 'concrete'], labels: ['footsteps', 'walking'] },
  { category: 'movement-people', subcategory: 'gear', source: 'synth-2050', dir: 'threat-command-audio/sfx-2050/exoframe', stem: 'exoframe_step_', dur: [0.6, 1.1], shape: 'steps', tags: ['exoframe', 'servo'], labels: ['mechanical', 'footsteps'] },
  { category: 'movement-vehicle', subcategory: 'engine', source: 'kenney-scifi', dir: 'sound-library/kenney/files/sci-fi/Audio', stem: 'spaceEngineLow_', dur: [1.6, 3.2], shape: 'hum', tags: ['engine', 'loop', 'low'], labels: ['engine idle', 'hum'] },
  { category: 'movement-vehicle', subcategory: 'tracks', source: 'sonniss-gdc-2019', dir: 'sound-library/sonniss-gdc-2019/files/Tank Tracks', stem: 'TankTracks_', dur: [2.0, 3.5], shape: 'hum', tags: ['tank', 'tracks', 'loop'], labels: ['tank', 'machinery'] },
  { category: 'movement-vehicle', subcategory: 'hover', source: 'synth-2050', dir: 'threat-command-audio/sfx-2050/hover', stem: 'hover_idle_', dur: [1.5, 2.5], shape: 'hum', tags: ['hover', 'loop'], labels: ['hum', 'engine idle'] },
  { category: 'movement-air', subcategory: 'helicopter', source: 'oga-helicopter', dir: 'sound-library/oga-helicopter/files', stem: 'heli_', dur: [2.0, 3.5], shape: 'rotor', tags: ['helicopter', 'rotor', 'loop'], labels: ['helicopter', 'engine'] },
  { category: 'movement-air', subcategory: 'drone', source: 'synth-2050', dir: 'threat-command-audio/sfx-2050/drone', stem: 'drone_pass_', dur: [1.2, 2.2], shape: 'rotor', tags: ['drone', 'flyby'], labels: ['drone', 'buzz'] },
  { category: 'interface', subcategory: 'click', source: 'kenney-scifi', dir: 'sound-library/kenney/files/sci-fi/Audio', stem: 'computerNoise_', dur: [0.1, 0.3], shape: 'beep', tags: ['ui', 'beep'], labels: ['beep', 'click'] },
];

// Original 2050 lines (docs/skins/2050/voice/*.json); a real catalogue reads them from the voice runs.
const VOICES: Array<{ faction: string; unit: string; lines: Record<string, string[]> }> = [
  { faction: 'Argent', unit: 'Warden', lines: { select: ["Frame's warm. Go ahead.", 'Warden on the net.', 'Send it.'], move: ['Rerouting. Eyes up.', 'Plotting the path.'], attack: ['Painting target. Sending rounds.', 'Contact. Weapons free.'], create: ['Exoframe synced. Warden reporting.'] } },
  { faction: 'Argent', unit: 'Lancer', lines: { select: ['Lancer, launcher hot.', 'Seekers primed.'], move: ['Shifting to a firing lane.'], attack: ['Lock acquired. Missile away.', 'Fire and forget.'], create: ['Lancer team, launcher calibrated.'] } },
  { faction: 'Argent', unit: 'Wraith', lines: { select: ['Invisible, as requested.', 'I was already here.'], move: ['Slipping through.', 'Through the blind spot.'], attack: ['Lights out.', 'They never heard it.'] } },
  { faction: 'Kiln', unit: 'Breaker', lines: { select: ['Breaker. Rockets loaded.', 'Show me armour.'], move: ['Closing on steel.', 'Hunting armour.'], attack: ['Shaped charge, away.', 'That hull is mine.'], create: ['Breaker team, here to split their armour.'] } },
  { faction: 'Kiln', unit: 'Splicer', lines: { select: ['Splicer. Rig is cold.', 'Which network?'], move: ['Packing the rig.'], attack: ['Tapping their accounts.', 'Inside their system.'] } },
  { faction: 'Fray', unit: 'Partisan', lines: { select: ["Talk to me, I'm listening.", "Rifle's loaded."], move: ['Taking the back alleys.', 'Keeping my head down.'], attack: ['Pop them!', 'Shoot and scoot.'], create: ["New face. Old rifle. Let's go."] } },
  { faction: 'Fray', unit: 'Barb', lines: { select: ["Barb. Rocket's printed.", 'Got something armoured?'], move: ['Running with the tube.'], attack: ['Rocket out!', 'Crack that shell.'] } },
  { faction: 'Fray', unit: 'Tinker', lines: { select: ['What needs fixing?', 'Tinker. Tools out.'], move: ['Hauling my kit.'], attack: ["I build, I don't shoot."] } },
];

const REASONS = ['clean, sharp attack, no clipping', 'usable but thin low end', 'long silent tail, needs trimming', 'clipped peaks at the start', 'good fit for the category, punchy', 'noisy floor, hiss under the tail', 'clear delivery, radio treatment sits well', 'mumbled ending, retake suggested', 'too quiet against the rest of the set', 'strong, distinctive, reads at a distance'];

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 0x100000000; };
}

/** Amplitude envelope (0..1) of a shape at time fraction x of the sound. */
function envelope(shape: Shape, x: number, wobble: number): number {
  switch (shape) {
    case 'burst': return Math.exp(-x * 9) * (0.85 + 0.15 * Math.sin(x * 60 * wobble));
    case 'whoosh': return Math.sin(Math.PI * Math.min(1, x * 1.2)) ** 2 * (x < 0.83 ? 1 : 0.7);
    case 'sweep': return Math.exp(-x * 4) * (x < 0.02 ? x / 0.02 : 1);
    case 'boom': return (x < 0.01 ? x / 0.01 : 1) * Math.exp(-x * 3.2);
    case 'hum': return 0.55 + 0.1 * Math.sin(x * 20 * wobble);
    case 'rotor': return 0.35 + 0.3 * Math.abs(Math.sin(x * 40 * wobble));
    case 'steps': { const p = (x * 4 * wobble) % 1; return Math.exp(-p * 14); }
    case 'beep': return x < 0.85 ? 0.7 : 0.7 * (1 - (x - 0.85) / 0.15);
    case 'speech': { const syl = Math.abs(Math.sin(x * Math.PI * (5 + 3 * wobble))); return (0.25 + 0.6 * syl) * (x > 0.92 ? (1 - x) / 0.08 : 1); }
  }
}

function waveformOf(shape: Shape, wobble: number, gain: number): number[] {
  return Array.from({ length: 64 }, (_, i) => Math.round(Math.min(1, envelope(shape, (i + 0.5) / 64, wobble) * gain) * 1000) / 1000);
}

export interface FixtureItem { id: string; path: string; shape: Shape; duration: number; wobble: number; gain: number }

/** A deterministic catalogue of `n` items: about a third voices, the rest sound effects. */
export function makeCatalog(n: number, seed = 7): { catalog: Record<string, unknown>; files: FixtureItem[] } {
  const r = rng(seed);
  const items: Record<string, unknown>[] = [];
  const files: FixtureItem[] = [];
  const counters = new Map<string, number>();
  const voiceLines = VOICES.flatMap((v) => Object.entries(v.lines).flatMap(([line, texts]) => texts.map((text, i) => ({ ...v, line, text, n: i + 1 }))));
  for (let i = 0; i < n; i++) {
    const voice = i % 3 === 1;
    const wobble = 0.7 + r() * 0.6;
    const gain = 0.55 + r() * 0.45;
    const aiRating = r() < 0.06 ? undefined : 1 + Math.min(4, Math.floor(r() * r() * 3 + r() * 3));
    let item: Record<string, unknown>;
    if (voice) {
      const v = voiceLines[Math.floor(r() * voiceLines.length)]!;
      const key = `${v.unit}${v.line}${v.n}`;
      const take = (counters.get(key) ?? 0) + 1;
      counters.set(key, take);
      const folder = `${v.unit}Voice${v.line[0]!.toUpperCase()}${v.line.slice(1)}`;
      const path = `threat-command-audio/voices-2050/${folder}/${folder}_${v.n}${take > 1 ? `_t${take}` : ''}.wav`;
      const duration = Math.round((0.7 + v.text.length * 0.045 + r() * 0.3) * 100) / 100;
      item = {
        id: `voices-2050/${folder}_${v.n}${take > 1 ? `_t${take}` : ''}`, source: 'voices-2050', path, kind: 'voice', category: 'voice-unit', subcategory: v.line,
        tags: [v.faction.toLowerCase(), v.line], duration, sampleRate: 44100, channels: 1,
        voice: { faction: v.faction, unit: v.unit, line: v.line, text: v.text, take },
        waveform: waveformOf('speech', wobble, gain),
      };
      files.push({ id: item.id as string, path, shape: 'speech', duration, wobble, gain });
    } else {
      const rec = SFX[Math.floor(r() * SFX.length)]!;
      const k = (counters.get(rec.stem) ?? 0);
      counters.set(rec.stem, k + 1);
      const path = `${rec.dir}/${rec.stem}${String(k).padStart(3, '0')}.wav`;
      const duration = Math.round((rec.dur[0] + r() * (rec.dur[1] - rec.dur[0])) * 100) / 100;
      item = {
        id: `${rec.source}/${rec.stem}${String(k).padStart(3, '0')}`, source: rec.source, path, kind: 'sfx', category: rec.category, subcategory: rec.subcategory,
        tags: rec.tags.slice(0, 1 + Math.floor(r() * rec.tags.length)), duration, sampleRate: r() < 0.5 ? 44100 : 48000, channels: r() < 0.7 ? 1 : 2,
        loop: rec.shape === 'hum' || rec.shape === 'rotor',
        waveform: waveformOf(rec.shape, wobble, gain),
      };
      files.push({ id: item.id as string, path, shape: rec.shape, duration, wobble, gain });
      const labels = rec.labels.map((label, j) => ({ label, score: Math.round((0.75 - j * 0.3 + r() * 0.2) * 100) / 100 }));
      item.aiLabels = labels;
    }
    const peakDb = Math.round((20 * Math.log10(gain) - r() * 0.5) * 10) / 10;
    item.peakDb = peakDb;
    item.loudnessDb = Math.round((peakDb - 12 - r() * 8) * 10) / 10;
    item.ai = aiRating === undefined ? undefined : {
      rating: aiRating,
      reason: REASONS[Math.floor(r() * REASONS.length)],
      confidence: Math.round((0.4 + r() * 0.55) * 100) / 100,
      labels: (item.aiLabels as unknown[] | undefined) ?? [{ label: 'speech', score: 0.9 }, { label: 'radio', score: Math.round(r() * 50) / 100 }],
    };
    delete item.aiLabels;
    items.push(item);
  }
  // similar: the nearest items of the same category by waveform distance (what the real generator does with embeddings)
  for (const a of items) {
    const wa = a.waveform as number[];
    a.similar = items.filter((b) => b !== a && b.category === a.category)
      .map((b) => ({ id: b.id as string, d: (b.waveform as number[]).reduce((s, v, j) => s + (v - wa[j]!) ** 2, 0) }))
      .sort((x, y) => x.d - y.d).slice(0, 6).map((x) => x.id);
  }
  return { catalog: { format: 'gen.audio-library/1', generated: '2026-10-22T00:00:00Z', sources: SOURCES, categories: CATEGORIES, items }, files };
}

/** A 16-bit mono PCM WAV of the item's envelope over a tone or noise, at 16 kHz. */
export function synthWav(f: FixtureItem): Uint8Array {
  const rate = 16000;
  const n = Math.max(1, Math.round(f.duration * rate));
  const buf = new Uint8Array(44 + n * 2);
  const dv = new DataView(buf.buffer);
  const str = (o: number, s: string): void => { for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true);
  dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, n * 2, true);
  const r = rng(f.id.length * 7919 + Math.round(f.wobble * 1000));
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const x = i / n;
    const t = i / rate;
    const env = envelope(f.shape, x, f.wobble) * f.gain;
    let s: number;
    switch (f.shape) {
      case 'sweep': phase += (2 * Math.PI * (1800 - 1400 * x)) / rate; s = Math.sin(phase); break;
      case 'beep': s = Math.sin(2 * Math.PI * 880 * t); break;
      case 'hum': s = 0.6 * Math.sin(2 * Math.PI * 55 * t) + 0.3 * Math.sin(2 * Math.PI * 110 * t) + 0.1 * (r() * 2 - 1); break;
      case 'speech': s = 0.5 * Math.sin(2 * Math.PI * 140 * t) + 0.3 * Math.sin(2 * Math.PI * 700 * t) + 0.2 * Math.sin(2 * Math.PI * 1200 * t); break;
      case 'boom': s = (r() * 2 - 1) * 0.6 + 0.4 * Math.sin(2 * Math.PI * 40 * t); break;
      default: s = r() * 2 - 1;
    }
    dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s * env)) * 32000, true);
  }
  return buf;
}

// CLI: `catalog <n> <out.json>` or `qa <n> <dir>`
const argv = typeof process !== 'undefined' ? process.argv : [];
if (argv[1] && /audioLibraryFixture\.ts$/.test(argv[1])) {
  const [, , mode, nRaw, out] = argv;
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { dirname, join } = await import('node:path');
  const n = Number(nRaw);
  if (!out || !Number.isInteger(n) || n < 1 || (mode !== 'catalog' && mode !== 'qa')) {
    console.error('usage: audioLibraryFixture.ts catalog <n> <out.json> | qa <n> <dir>');
    process.exit(2);
  }
  const { catalog, files } = makeCatalog(n);
  if (mode === 'catalog') {
    writeFileSync(out, `${JSON.stringify(catalog, null, 1)}\n`);
  } else {
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'catalog.json'), JSON.stringify(catalog));
    // every 40th file is left out on purpose, so the page's "file missing" state shows up in QA
    files.forEach((f, i) => {
      if (i % 40 === 39) return;
      const p = join(out, 'lib', f.path);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, synthWav(f));
    });
  }
  console.log(`${mode}: ${n} items -> ${out}`);
}
