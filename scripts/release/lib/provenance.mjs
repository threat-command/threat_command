// Provenance manifest (docs/plans/release-prep.md R3): every tracked binary asset resolves to exactly one entry
// with a source and a licence. `buildManifest` derives the entries from the pack metadata that already exists
// (CREDITS.md, music.json, licenses.json, SHA256SUMS, concept-urls.txt) plus a short table of directory rules.
// `checkManifest` is what the test and the generator's --check run.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { matcher, parseGlobList } from './globs.mjs';

export const BINARY_RE = /\.(ogg|oga|opus|wav|mp3|flac|m4a|webp|png|jpe?g|gif|avif|ico|svg|glb|gltf|hdr|exr|ktx2?|basis|woff2?|ttf|otf|wasm|tcsave|mp4|webm|mov|zip|pdf)$/i;
export const STATUSES = ['ok', 'pending', 'open', 'private'];

export const CC_BY_NC_SA = 'CC-BY-NC-SA-4.0';
const CC0 = 'CC0-1.0';
const CC_BY = 'CC-BY-4.0';
const GPL = 'GPL-3.0-or-later';
const WIRO = { aiVendor: 'Google (Gemini image, "Nano Banana") via Wiro', aiTool: 'wiro.ai run_model' };
const TRIPO = { aiVendor: 'Tripo (paid API account)', aiTool: 'Tripo API' };

export function trackedFiles(root) {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 1 << 28 }).toString('utf8');
  return out.split('\0').filter(Boolean);
}
export const trackedBinaries = (root) => trackedFiles(root).filter((f) => BINARY_RE.test(f));

// release/private-paths.txt, read by the one matcher export uses (lib/globs.mjs).
export function loadPrivateMatcher(root) {
  return matcher(parseGlobList(read(root, 'release/private-paths.txt')));
}

const read = (root, p) => readFileSync(join(root, p), 'utf8');
const readJson = (root, p) => JSON.parse(read(root, p));

export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
    else if (c === '*') re += '[^/]*';
    else re += c.replace(/[.+^${}()|[\]\\?]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}

const normLicence = (s) => ({ 'CC0 1.0': CC0, 'CC BY 4.0': CC_BY }[s] ?? s);

// ---- derived entries -------------------------------------------------------------------------------------------

function parseSfxCredits(root) {
  const text = read(root, 'content/packs/u2050-audio/CREDITS.md').split(/^Music, played/m)[0];
  const sources = [];
  for (const line of text.split('\n')) {
    const m = /^- \*\*(.+?)\*\* by (.+?), (CC0 1\.0|CC BY 4\.0), (https?:\/\/\S+?): (.*)$/.exec(line);
    if (!m) {
      if (line.startsWith('- **')) throw new Error(`CREDITS.md: unparsed source line: ${line.slice(0, 100)}`);
      continue;
    }
    sources.push({ name: m[1], author: m[2], licence: normLicence(m[3]), url: m[4], events: new Set(m[5].split(', ').map((s) => s.trim())) });
  }
  return sources;
}

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Events whose sound is procedural, by the recipe file docs/skins/2050/sfx.json (an event named there, a unit's
// weapon with a recipe, or a death pool some unit uses).
function proceduralEvents(root) {
  const d = readJson(root, 'docs/skins/2050/sfx.json');
  const text = JSON.stringify(d);
  const units = d.units ?? [];
  const compact = (n) => n.replace(/[^A-Za-z0-9]/g, '');
  const weapons = new Set(units.filter((u) => u.weapon).map((u) => compact(u.name) + 'Weapon'));
  const pools = new Set(units.filter((u) => u.die).map((u) => 'DiePool' + String(u.die).replace(/(^|[^A-Za-z0-9])([a-z])/g, (_, __, c) => c.toUpperCase()).replace(/[^A-Za-z0-9]/g, '')));
  return (event) => text.includes(`"${event}"`) || weapons.has(event) || pools.has(event);
}

function sfxEntries(root, files) {
  const sources = parseSfxCredits(root);
  const isProcedural = proceduralEvents(root);
  if (!sources.length) throw new Error('CREDITS.md: no sfx sources parsed');
  const groups = new Map();
  for (const f of files) {
    const event = /\/([^/]+?)_\d+\.ogg$/.exec(f)?.[1];
    if (!event) throw new Error(`sfx file without an event name: ${f}`);
    const used = sources.filter((s) => s.events.has(event));
    const unrecorded = used.length === 0 && !isProcedural(event);
    const key = unrecorded ? '!unrecorded' : used.map((s) => s.name).sort().join('|');
    if (!groups.has(key)) groups.set(key, { used, paths: [], unrecorded });
    groups.get(key).paths.push(f);
  }
  const entries = [];
  for (const [key, g] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    const thirdParty = g.used.map((s) => ({ name: s.name, author: s.author, licence: s.licence, url: s.url }));
    const needsCredit = thirdParty.filter((t) => t.licence === CC_BY);
    if (g.unrecorded) {
      entries.push({ ...openEntry('u2050-audio-sfx-unrecorded', g.paths, 'no credited source in CREDITS.md and no procedural recipe in docs/skins/2050/sfx.json', CC_BY_NC_SA), checks: ['sound with no recorded origin'] });
      continue;
    }
    entries.push({
      id: 'u2050-audio-sfx-' + (g.used.length ? g.used.map((u) => slug(u.author).split('-')[0]).sort().join('+') : 'synth-only'),
      paths: g.paths,
      source: 'Synthesised layers (tools/audio/synth.py, tools/audio/sfx.py)' + (thirdParty.length ? ' mixed with recordings from the open-licence packs in thirdParty' : ''),
      licence: CC_BY_NC_SA,
      credit: needsCredit.map((t) => `${t.name} by ${t.author}, CC BY 4.0, ${t.url} (changes made: trimmed, re-pitched, mixed)`).join('; '),
      thirdParty,
      status: 'ok',
      notes: 'Mixes of ours and open-licence recordings. Proved by credit, not by content (a layer from a source outside CREDITS.md cannot be detected by any scan).',
    });
  }
  return entries;
}

function movementEntries(root, files) {
  const recipePath = 'docs/skins/2050/movement-sfx.json';
  const recipe = readJson(root, recipePath);
  const byFile = new Map(recipe.loops.map((row) => [`content/packs/u2050-audio/audio/movement/${row.event}.ogg`, row]));
  return files.map((file) => {
    const row = byFile.get(file);
    const id = `u2050-audio-movement-${slug(file.split('/').pop().replace(/\.ogg$/, ''))}`;
    if (!row) return openEntry(id, [file], 'not listed in the locomotion recipe', CC_BY_NC_SA);
    const source = recipe.sources[row.source];
    const licence = normLicence(source.licence);
    const edits = 'trimmed, filtered, arranged as needed, crossfaded and levelled';
    const layer = row.tread ? recipe.synth[row.tread.synth] : null;
    return { id, paths: [file], source: `Existing recordings edited into loops (${recipePath}, tools/audio/movement_pack.py)` + (layer ? `, mixed with an original ${layer.name.toLowerCase()} layer` : ''), licence: CC_BY_NC_SA,
      credit: `${source.name} by ${source.author}, ${source.licence}, ${source.url} (changes made: ${edits})` + (layer ? `; ${layer.name} (${layer.licence}) made for this game` : ''),
      thirdParty: [{ ...source, licence }], status: 'ok' };
  });
}

function musicEntries(root, files) {
  const music = readJson(root, 'content/packs/u2050-audio/audio/music.json');
  const byFile = new Map(music.tracks.map((t) => [`content/packs/u2050-audio/${t.file}`, t]));
  // Two cuts are separate files of a track that is also a game track (tools/audio/test_audio.py).
  const cuts = {
    'content/packs/u2050-audio/audio/music/victory_jumping_cyborg.ogg': 'jumping_cyborg',
    'content/packs/u2050-audio/audio/music/defeat_system_overload.ogg': 'system_overload',
  };
  const entries = [];
  for (const f of files) {
    const cutOf = cuts[f];
    const t = byFile.get(f) ?? (cutOf && music.tracks.find((x) => x.id === cutOf));
    if (!t) { entries.push(openEntry(`u2050-audio-music-${slug(f.split('/').pop())}`, [f], 'unknown music file', CC_BY_NC_SA)); continue; }
    const licence = normLicence(t.licence);
    entries.push({
      id: 'u2050-audio-music-' + slug(f.split('/').pop().replace(/\.ogg$/, '')),
      paths: [f],
      source: t.sourceUrl,
      licence,
      credit: t.credit ?? `${t.title} by ${t.artist}, ${t.album}, ${t.licence}, ${t.sourceUrl}`,
      thirdParty: [{ name: t.album, author: t.artist, licence, url: t.sourceUrl }],
      status: 'ok',
      notes: cutOf ? `A cut of the track "${t.title}" (${cutOf}).` : `Played as recorded: "${t.title}", encoded to Ogg Opus and brought to one loudness.`,
    });
  }
  return entries;
}

const TERRAIN_ALIAS = { mossgrass: 'mossygrass' };
function worldEntries(root, files) {
  const lic = readJson(root, 'content/packs/u2050-world/licenses.json');
  const byUse = new Map();
  for (const a of lic.assets) for (const u of a.usedFor) byUse.set(slug(u.split(' (')[0]), a);
  const entries = [];
  for (const f of files) {
    const base = f.split('/').pop().replace(/\.png$/, '');
    let key;
    if (/^u2050-/.test(base)) { const n = base.slice(6); key = 'u2050-terrain-' + (TERRAIN_ALIAS[n] ?? n); }
    else key = 'u2050-road-' + base.replace(/-road$/, '');
    const a = byUse.get(key);
    if (!a) { entries.push(openEntry('u2050-world-' + slug(base), [f], 'no matching row in content/packs/u2050-world/licenses.json', CC0)); continue; }
    entries.push({
      id: 'u2050-world-' + slug(base),
      paths: [f],
      source: a.page,
      licence: CC0,
      credit: '',
      thirdParty: [{ name: `ambientCG ${a.asset}`, author: 'ambientCG', licence: CC0, url: a.page }],
      sha256: a.archiveSha256,
      shaOf: `source archive ${a.archive}`,
      status: 'ok',
      notes: `Colour map ${a.file}; ${lic.processing ? 'processing: ' + (typeof lic.processing === 'string' ? lic.processing : JSON.stringify(lic.processing)).slice(0, 200) : ''}`.trim(),
    });
  }
  return entries;
}

function decoderEntries(root, files) {
  const sums = new Map();
  for (const l of read(root, 'packages/client/vendor/decoders/SHA256SUMS').split('\n')) {
    const m = /^([0-9a-f]{64})\s+(\S+)$/.exec(l.trim());
    if (m) sums.set('packages/client/vendor/decoders/' + m[2], m[1]);
  }
  return files.map((f) => {
    const zstd = /zstddec/.test(f);
    return {
      id: 'decoder-' + slug(f.split('/').pop()),
      paths: [f],
      source: 'https://cdn.babylonjs.com/' + f.replace('packages/client/vendor/decoders/', '') + ' (Babylon.js 9.28.0, fetched 2026-10-21; packages/client/vendor/decoders/README.md)',
      licence: zstd ? 'BSD-3-Clause' : 'Apache-2.0',
      credit: zstd ? 'Zstandard decoder, Facebook (BSD; text in packages/client/vendor/decoders/licenses/zstd-BSD.txt)' : 'Basis Universal transcoder, Binomial (Apache-2.0; text in packages/client/vendor/decoders/licenses/basis-universal-Apache-2.0.txt)',
      sha256: sums.get(f) ?? null,
      shaOf: 'the file (SHA256SUMS)',
      status: sums.get(f) ? 'ok' : 'open',
      notes: 'Third-party binary, kept under its own licence.',
    };
  });
}

function conceptTaskIds(root, faction) {
  const ids = {};
  for (const l of read(root, `docs/skins/2050/${faction}/concept-urls.txt`).split('\n')) {
    const m = /^(\S+)\s+https?:\/\/\S+\/(\d+)_Image\d+\.webp/.exec(l.trim());
    if (m) ids[`docs/skins/2050/${faction}/art/${m[1]}.webp`] = m[2];
  }
  return ids;
}

// ---- static directory rules ------------------------------------------------------------------------------------

function openEntry(id, paths, why, licence) {
  return { id, paths, source: 'unknown', licence, credit: '', status: 'open', notes: why };
}

const FACTIONS = ['argent', 'fray', 'kiln', 'null-directive'];

function staticRules(root) {
  const rules = [];
  const add = (r) => {
    if (!STATUSES.includes(r.status)) throw new Error(`rule ${r.id}: status must be stated`);
    rules.push({ credit: '', ...r });
  };
  for (const fx of FACTIONS) {
    const ids = conceptTaskIds(root, fx);
    add({ status: 'ok', id: `skins-${fx}-art`, globs: [`docs/skins/2050/${fx}/art/*.webp`], source: `Concept renders from docs/skins/2050/${fx}/concept-prompts.json (URLs and task ids in concept-urls.txt)`, licence: CC_BY_NC_SA, ...WIRO, taskIds: ids,
      notes: 'AI output has little or no copyright (USCO Part 2); the NC-SA label is the project\'s request. Files without a task id in concept-urls.txt are renders made outside the unit list (walls, drones, ciphers).' });
    if (fx !== 'null-directive') add({ status: 'ok', id: `skins-${fx}-turnaround`, globs: [`docs/skins/2050/${fx}/turnaround/*.webp`], source: 'Turnaround sheets made from the concept render of the same unit', licence: CC_BY_NC_SA, ...WIRO });
    add({ status: 'ok', id: `skins-${fx}-ability-art`, globs: [`docs/skins/2050/${fx}/ability-art/*.webp`], source: 'tools/skin-art/render_ability_icons.py: picked render of the faction\'s own unit doing the action', licence: CC_BY_NC_SA, ...WIRO });
    add({ id: `skins-${fx}-icons`, globs: [`docs/skins/2050/${fx}/icon/*.webp`, `docs/skins/2050/${fx}/icon512/*.webp`], source: 'Button icons: a mix of AI renders (unit, building and ability-art cuts: tools/skin-art/render_ability_icons.py, render_upgrade_icons.py) and our own drawings (glyphs: draw_glyph_icons.py)', licence: CC_BY_NC_SA, ...WIRO,
      status: 'ok', notes: 'solar.io, 2026-12-21: ship, labelled as a mix of AI and our own. Which file is which is not recorded per file.' });
  }
  // The capturable structures' five concept renders (docs/licensing.md, "Capturable structures"): the same Wiro
  // recipe as a faction's concepts, but the neutral set has concept-urls.txt and art/ only, so its scope stops at
  // art/ rather than joining the faction loop (no concept-prompts.json, turnaround, ability-art or icon sets).
  add({ status: 'ok', id: 'skins-neutral-art', globs: ['docs/skins/2050/neutral/art/*.webp'],
    source: 'Concept renders through Wiro (Google Nano Banana 2.1 Advanced) for the capturable structures, rebuilt 2026-12-13 (URLs and task ids in concept-urls.txt)',
    licence: CC_BY_NC_SA, ...WIRO, taskIds: conceptTaskIds(root, 'neutral'),
    notes: 'AI output has little or no copyright (USCO Part 2); the NC-SA label is the project\'s request. All five files have a task id in concept-urls.txt; nothing from outside the render went in, so there is nothing to credit.' });
  // the five orders on every faction's bar (Guard, Guard area, Evacuate, Rally point, Sell), rendered in no faction's look; every file is a cut of one picked render
  add({ status: 'ok', id: 'skins-shared-ability-art', globs: ['docs/skins/2050/shared/ability-art/*.webp'], source: 'tools/skin-art/render_ability_icons.py: picked render of an order every faction gives (ability-renders.json `shared/order-*`, Wiro URL in `render`)', licence: CC_BY_NC_SA, ...WIRO });
  add({ status: 'ok', id: 'skins-shared-icons', globs: ['docs/skins/2050/shared/icon/*.webp', 'docs/skins/2050/shared/icon512/*.webp'], source: 'Button icons: 512 and 256 px cuts of docs/skins/2050/shared/ability-art (render_ability_icons.py cut)', licence: CC_BY_NC_SA, ...WIRO });
  add({ id: 'skins-argent-art-painterly',paths: ['docs/skins/2050/argent/art-painterly/comet.webp', 'docs/skins/2050/argent/art-painterly/command-hub.webp', 'docs/skins/2050/argent/art-painterly/conductor.webp', 'docs/skins/2050/argent/art-painterly/dart.webp', 'docs/skins/2050/argent/art-painterly/depot.webp', 'docs/skins/2050/argent/art-painterly/drop-pad.webp', 'docs/skins/2050/argent/art-painterly/ferry.webp', 'docs/skins/2050/argent/art-painterly/flight-deck.webp', 'docs/skins/2050/argent/art-painterly/foundry.webp', 'docs/skins/2050/argent/art-painterly/fusion-plant.webp', 'docs/skins/2050/argent/art-painterly/hush.webp', 'docs/skins/2050/argent/art-painterly/interceptor.webp', 'docs/skins/2050/argent/art-painterly/kite.webp', 'docs/skins/2050/argent/art-painterly/lancer.webp', 'docs/skins/2050/argent/art-painterly/longbow.webp', 'docs/skins/2050/argent/art-painterly/lumen.webp', 'docs/skins/2050/argent/art-painterly/mantis.webp', 'docs/skins/2050/argent/art-painterly/mason.webp', 'docs/skins/2050/argent/art-painterly/mender.webp', 'docs/skins/2050/argent/art-painterly/muster-point.webp', 'docs/skins/2050/argent/art-painterly/needle.webp', 'docs/skins/2050/argent/art-painterly/ops-center.webp', 'docs/skins/2050/argent/art-painterly/orbital-lance.webp', 'docs/skins/2050/argent/art-painterly/rail-battery.webp', 'docs/skins/2050/argent/art-painterly/sabre.webp', 'docs/skins/2050/argent/art-painterly/shade.webp', 'docs/skins/2050/argent/art-painterly/shrike.webp', 'docs/skins/2050/argent/art-painterly/sweeper.webp', 'docs/skins/2050/argent/art-painterly/vigil.webp', 'docs/skins/2050/argent/art-painterly/warden.webp', 'docs/skins/2050/argent/art-painterly/wraith.webp'],  // exact files: D5 cleared these, a new file must be reviewed
    source: 'Painterly variants of the Argent concept renders', licence: CC_BY_NC_SA, ...WIRO,
    status: 'ok', notes: 'D5 cleared: solar.io reviewed the images for Zero Hour likeness on 2026-11-19 ("d5 art looks fine").' });
  add({ status: 'ok', id: 'skins-argent-img-svg', globs: ['docs/skins/2050/argent/img/*.svg'], source: 'Our own SVG concept sketches (commit 86a8b8bb, Argent roster draft)', licence: CC_BY_NC_SA });
  add({ id: 'skins-ui-art', paths: ['docs/skins/2050/ui/art/original-commander.webp'], source: 'Front-door commander art (same files as apps/game/src/frontDoor/art)', licence: CC_BY_NC_SA, ...WIRO,
    status: 'ok', notes: 'D5 cleared: solar.io reviewed original-commander.webp on 2026-11-19.' });
  add({ id: 'skins-ui-sheets', globs: ['docs/skins/2050/ui/*.webp'], source: 'Review sheets of our own command and hack icons: composites of a mix of AI renders and our own drawings', licence: CC_BY_NC_SA, ...WIRO,
    status: 'ok', notes: 'Same footing as the skins-*-icons entries (solar.io, 2026-12-21).' });
  add({ status: 'ok', id: 'skins-ui-screens', globs: ['docs/skins/2050/ui/screens/*.webp'], source: 'Screenshots of our own 2050 front door UI', licence: CC_BY_NC_SA });
  add({ id: 'frontdoor-art', paths: ['apps/game/src/frontDoor/art/original-commander.webp'], source: 'Front-door commander art', licence: CC_BY_NC_SA, ...WIRO,
    status: 'ok', notes: 'D5 cleared: solar.io reviewed original-commander.webp on 2026-11-19. Generator task id not recorded in the repo.' });
  add({ id: 'commander-2050-art', paths: ['apps/game/src/frontDoor/art/2050-commander.webp', 'docs/skins/2050/ui/art/2050-commander.webp'], source: 'Front-door 2050 commander art', licence: CC_BY_NC_SA, ...WIRO,
    status: 'ok', notes: 'Approved by solar.io 2026-12-21: ship it.' });
  add({ id: 'skins-unit-pilots', globs: ['docs/skins/2050/unit-pilots/*.webp'], source: 'Pilot-run comparison sheets and viewer shots of our unit models', licence: CC_BY_NC_SA,
    status: 'open', checks: ['file names compare our units to Zero Hour ones (ram-vs-battlemaster.webp); a sheet that shows EA art cannot ship'], notes: 'solar.io to look, then keep, redraw or drop.' });
  add({ id: 'skins-sabre-pilot', globs: ['docs/skins/2050/sabre-pilot/*.webp'], source: 'Sabre generator bake-off sheets (Tripo, Pixal3D, Rodin, Hunyuan outputs side by side)', licence: CC_BY_NC_SA,
    status: 'open', checks: ['sheets show Rodin and Hunyuan3D output; docs/licensing.md says do not ship those'], notes: 'Keep only the Tripo views, or drop the sheets that show other generators.' });
  add({ id: 'skins-3d-test', globs: ['docs/skins/2050/3d-test/*.webp', 'docs/skins/2050/3d-test/*.glb'], source: 'Image-to-3D bake-off, 2026-10-18 (Trellis-2, Pixal3D, Hunyuan3D-2.1, Rodin via Wiro), from our Argent concept renders', licence: CC_BY_NC_SA,
    aiVendor: 'Wiro-hosted image-to-3D models (see source)', status: 'open', checks: ['mixes models whose terms say do not ship (Hunyuan3D-2.1, Rodin) with ones that are fine (TRELLIS MIT, Pixal3D)', 'per-file generator not recorded'] });
  add({ id: 'argent-pilot-models', globs: ['content/packs/u2050-argent-pilot/models/*.glb', 'content/packs/u2050-argent-pilot/anims/*.glb', 'content/packs/u2050-argent-pilot/textures/*.png'], source: 'Sabre: Tripo multiview_to_model from the concept render, then our Blender pipeline (tools/skin-art/bl_*.py); team-colour masks by tools/skin-art/team_mask.py', licence: CC_BY_NC_SA, ...TRIPO,
    status: 'ok', notes: 'Settled: Tripo output cleared under API agreement §5.2.2, paid account (docs/licensing.md, resolved 2026-10-21). Free-credit audit: first purchase before 10/19, all models clean (docs/plans/release-prep.md D8, approved by solar.io 2026-12-07). Task ids are in the generation logs outside the repo.' });
  add({ status: 'ok', id: 'engine-generic-look', globs: ['content/packs/engine-generic/**/*.png', 'content/packs/engine-generic/**/*.glb'], source: 'Procedural: tools/world/make-generic-look.ts and tools/maps/make-terrain-textures.ts from value noise and falloffs', licence: CC_BY_NC_SA,
    notes: 'Licence is an assumption: the directory is not in the 2050 list, but the files are 2050 look art. GPL-3.0-or-later would also fit (our generator output); solar.io to confirm.' });
  add({ status: 'ok', id: 'envlook-ground', globs: ['apps/game/src/render/envlook/ground-*.png'], source: 'tools/world/build-envlook-ground.ts from the pinned ambientCG 1K-PNG archives of the same slot colour maps (content/world/u2050/sources.json)', licence: CC0,
    thirdParty: [{ name: 'ambientCG', author: 'ambientCG', licence: CC0, url: 'https://ambientcg.com' }],
    notes: 'Derived normal+height packs of CC0 textures; no attribution needed.' });
  add({ status: 'ok', id: 'vet-markers', globs: ['apps/game/src/render/vetmarks/*.png', 'apps/game/src/render/vetmarks/*.svg'],
    source: 'The 2050 veteran rank markers (Battle flag for Kiln and Fray, Plates for Argent and Null Directive; picked 2026-12-14): our own vector drawings, the .svg beside each PNG, rendered at 1x, 2x and 3x. No image generator and no outside art.', licence: CC_BY_NC_SA });
  add({ status: 'ok', id: 'studio-hdr', globs: ['packages/client/src/render/env/studio_small_09_1k.hdr'], source: 'https://polyhaven.com/a/studio_small_09 (Studio Small 09, 1K; packages/client/src/render/env/README.md)', licence: CC0, credit: 'Studio Small 09 by Poly Haven',
    thirdParty: [{ name: 'Studio Small 09', author: 'Poly Haven', licence: CC0, url: 'https://polyhaven.com/a/studio_small_09' }] });
  add({ status: 'ok', id: 'font-archivo', globs: ['apps/game/src/ui/theme2050/fonts/archivo-latin.woff2'], source: 'Archivo (Google Fonts, Latin subset as served), apps/game/src/ui/theme2050/fonts/OFL.txt', licence: 'OFL-1.1', credit: 'Copyright 2020 The Archivo Project Authors (https://github.com/Omnibus-Type/Archivo)' });
  add({ status: 'ok', id: 'font-oxanium', globs: ['apps/game/src/mod/fonts/oxanium-latin.woff2'], source: 'Oxanium (Google Fonts, Latin subset as served), apps/game/src/mod/fonts/OFL.txt', licence: 'OFL-1.1', credit: 'Copyright 2019 The Oxanium Project Authors (https://github.com/sevmeyer/oxanium)' });
  add({ status: 'ok', id: 'font-ibm-plex', globs: ['apps/game/src/mod/fonts/ibm-plex-*.woff2'], source: 'IBM Plex Sans and Mono (Google Fonts, Latin subsets as served), apps/game/src/mod/fonts/OFL.txt', licence: 'OFL-1.1', credit: 'Copyright 2017 IBM Corp. with Reserved Font Name "Plex"' });
  add({ status: 'ok', id: 'maps-generated', globs: ['content/maps/**/*.png'], source: 'Our map generator and the hand-made first map (heightmap, paint and passability layers)', licence: CC_BY_NC_SA });
  add({ status: 'ok', id: 'test-saves', globs: ['content/test-saves/*.tcsave'], source: 'scripts/make-test-saves.ts (our own engine state files, test fixtures)', licence: GPL });
  add({ status: 'ok', id: 'research-road-sheet', globs: ['docs/research/road-patterns-sheet.webp'], source: 'Our comparison sheet of road patterns measured from US public-domain data (TIGER, NLCD, 3DEP; commit 288969f9)', licence: CC_BY_NC_SA });
  add({ id: 'maps-quality-survey', globs: ['docs/plans/maps-quality/*.jpg'], source: 'Survey screenshots for the maps-quality plan', licence: CC_BY_NC_SA,
    status: 'open', checks: ['origin of the survey images not recorded (own generator screenshots, or reference imagery)'] });
  add({ id: 'qa-screenshots', globs: ['docs/qa/**/*.png', 'docs/qa/**/*.jpg', 'docs/qa/**/*.webp'], source: 'QA screenshots taken from our own 2050 build by the scripts in scripts/qa and tests', licence: CC_BY_NC_SA,
    status: 'open', checks: ['not looked at one by one: a shot of Zero Hour or of EA art in a comparison would be EA content'], notes: 'Cheapest fix: keep out of the public export (release/private-paths.txt) or have solar.io spot-check.' });
  for (const [file, name, author, url] of [
    ['loop_ambient_01', '50 CC0 Sci-Fi SFX', 'rubberduck', 'https://opengameart.org/content/50-cc0-sci-fi-sfx'],
    ['ambient', 'Futuristic SFX', 'Polar_34', 'https://polar-34.itch.io/futuristic-sfx'],
  ]) {
    add({ status: 'ok', id: `u2050-ambience-${slug(author)}`, paths: [`content/packs/u2050-audio/audio/ambience/${file}.ogg`],
      source: `${file} by ${author} (tools/audio/pack.py, mono Opus)`, licence: CC0, thirdParty: [{ name, author, licence: CC0, url }] });
  }
  add({ id: 'u2050-audio-voice', globs: ['content/packs/u2050-audio/audio/voice/*.ogg'], source: 'Our own designed voice clips (docs/skins/2050/voice), cloned and spoken with Qwen3-TTS (Apache-2.0 model); unmanned units are procedural (tools/audio/synth.py)', licence: CC_BY_NC_SA,
    aiVendor: 'Qwen3-TTS (Apache-2.0 model), run locally', aiTool: 'tools/audio/pilot.py (--engine qwen-clone)',
    thirdParty: [], status: 'ok', vctk: 'not used in shipped lines; pilot engines only',
    notes: 'Production run (voices-2050/manifest.json, 1,218 rows = the shipped files) used qwen-clone with references designed from text descriptions. VCTK clips in tools/audio/local_voices.json were only used by pilot engines.' });
  return rules;
}

/** The full manifest, with the internal notes and checks. Only the generator and its report see this. */
export function buildFull(root) {
  const bins = trackedBinaries(root);
  const take = (re) => bins.filter((f) => re.test(f));
  const entries = [
    ...sfxEntries(root, take(/^content\/packs\/u2050-audio\/audio\/sfx\//)),
    ...movementEntries(root, take(/^content\/packs\/u2050-audio\/audio\/movement\//)),
    ...musicEntries(root, take(/^content\/packs\/u2050-audio\/audio\/music\//)),
    ...worldEntries(root, take(/^content\/packs\/u2050-world\/(terrain|textures)\//)),
    ...decoderEntries(root, take(/^packages\/client\/vendor\/decoders\//)),
    ...staticRules(root),
  ];
  // An entry whose files are all kept out of the public export is "private", whatever its other state: the
  // provenance question only matters for files that ship. The reason it was open stays in checks/notes.
  const isPrivate = loadPrivateMatcher(root);
  const r = resolveFiles(bins, { entries });
  const filesOf = new Map();
  for (const [f, e] of r.resolved) (filesOf.get(e) ?? filesOf.set(e, []).get(e)).push(f);
  for (const e of entries) {
    const fs = filesOf.get(e) ?? [];
    if (e.status !== 'ok' && fs.length && fs.every(isPrivate)) e.status = 'private';
  }
  return {
    schema: 'tc.provenance/1',
    generatedBy: 'scripts/release/gen-provenance.mjs (do not edit by hand; edit the rules there and re-run)',
    licences: {
      code: GPL,
      ownAssets: `${CC_BY_NC_SA} by directory (content/packs/u2050-*, content/world/u2050, content/games/2050.json, docs/skins/2050)`,
      thirdParty: 'each entry keeps its own licence (CC0-1.0, CC-BY-4.0, OFL-1.1, Apache-2.0, BSD-3-Clause)',
    },
    statuses: {
      ok: 'source and licence known',
      pending: 'known source, a check is still outstanding',
      open: 'provenance unknown; blocks the public export',
      private: 'kept out of the public export (release/private-paths.txt)',
    },
    entries,
  };
}

/** What ships: no internal checks or notes, and a private entry says only that its files are not exported. */
export function toPublic(full) {
  const entries = full.entries.map((e) => {
    if (e.status === 'private') {
      return { id: e.id, ...(e.paths ? { paths: e.paths } : {}), ...(e.globs ? { globs: e.globs } : {}), source: 'kept out of the public export', licence: e.licence, credit: '', status: 'private' };
    }
    const { checks, notes, ...rest } = e;
    return rest;
  });
  return { ...full, entries };
}

export const buildManifest = (root) => toPublic(buildFull(root));

// ---- checking --------------------------------------------------------------------------------------------------

export function resolveFiles(files, manifest, { reasons = false } = {}) {
  const exact = new Map();
  const globbed = [];
  for (const e of manifest.entries) {
    for (const p of e.paths ?? []) (exact.get(p) ?? exact.set(p, []).get(p)).push(e);
    for (const g of e.globs ?? []) globbed.push([globToRegExp(g), e]);
  }
  const result = { unmatched: [], multiple: [], invalid: [], resolved: new Map() };
  for (const f of files) {
    const hits = new Set(exact.get(f) ?? []);
    for (const [re, e] of globbed) if (re.test(f)) hits.add(e);
    if (hits.size === 0) result.unmatched.push(f);
    else if (hits.size > 1) result.multiple.push(`${f} -> ${[...hits].map((e) => e.id).join(', ')}`);
    else result.resolved.set(f, [...hits][0]);
  }
  const seen = new Set();
  for (const e of manifest.entries) {
    if (seen.has(e.id)) result.invalid.push(`duplicate entry id ${e.id}`);
    seen.add(e.id);
    if ((!e.source || e.source === 'unknown') && e.status !== 'open' && e.status !== 'private') result.invalid.push(`${e.id}: no source and not open`);
    if (!e.licence) result.invalid.push(`${e.id}: no licence`);
    if (!STATUSES.includes(e.status)) result.invalid.push(`${e.id}: bad status ${e.status}`);
    if (reasons && e.status === 'pending' && !(e.checks?.length)) result.invalid.push(`${e.id}: pending without checks`);
    if (reasons && (e.status === 'open' || e.status === 'private') && !(e.checks?.length) && !e.notes) result.invalid.push(`${e.id}: open without a reason`);
    if (!(e.paths?.length || e.globs?.length)) result.invalid.push(`${e.id}: no paths or globs`);
  }
  const used = new Set([...result.resolved.values()]);
  result.unused = manifest.entries.filter((e) => !used.has(e)).map((e) => e.id);
  return result;
}

export function openReport(manifest, files) {
  const r = resolveFiles(files, manifest);
  const count = new Map();
  for (const e of r.resolved.values()) count.set(e, (count.get(e) ?? 0) + 1);
  const rows = manifest.entries.filter((e) => e.status !== 'ok');
  const toClear = rows.filter((e) => e.status !== 'private').length;
  const lines = [
    '# Provenance: open items for solar.io',
    '',
    'Generated by `node scripts/release/gen-provenance.mjs` from `release/provenance.json`. Do not edit by hand.',
    `${files.length} tracked binary assets, ${manifest.entries.length} manifest entries, ${toClear} not fully clear, ${rows.length - toClear} kept private.`,
    '`open` = provenance unknown or a shipping concern. `pending` = source known, a named check outstanding. `private` = kept out of the public export (release/private-paths.txt), so nothing to clear before publishing.',
    '',
  ];
  for (const status of ['open', 'pending', 'private']) {
    const sel = rows.filter((e) => e.status === status);
    lines.push(`## ${status === 'private' ? 'kept private' : status} (${sel.length} entries, ${sel.reduce((n, e) => n + (count.get(e) ?? 0), 0)} files)`, '');
    for (const e of sel) {
      lines.push(`- **${e.id}** (${count.get(e) ?? 0} files; ${(e.globs ?? e.paths).slice(0, 2).join(', ')}${(e.globs ?? e.paths).length > 2 ? ', ...' : ''}): ${e.source}`);
      for (const c of e.checks ?? []) lines.push(`  - ${c}`);
      if (e.notes) lines.push(`  - ${e.notes}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}
