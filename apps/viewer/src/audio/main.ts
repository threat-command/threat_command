// Entry of the Audio Library page (apps/viewer/audio.html). Loads the catalogue and solar.io's review from the dev-server
// endpoints (apps/viewer/dev/audioLibraryPlugin.ts), then hands both to AudioApp. `?fixture=1` opens the synthetic demo catalogue.
import './audio.css';
import { AudioApp } from './app';
import { Library, normaliseCatalog } from './model';
import { ReviewStore, httpTransport } from './store';

const root = document.getElementById('app');
if (!root) throw new Error('#app missing');
const params = new URLSearchParams(location.search);
const fixture = params.get('fixture') === '1';

try { if (JSON.parse(localStorage.getItem('gen.audioLibrary.prefs') ?? '{}').theme === 'light') document.documentElement.dataset.theme = 'light'; } catch { /* default theme */ }

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function banner(title: string, body: string): void {
  root!.innerHTML = `<div class="banner" role="alert"><h2>${esc(title)}</h2>${body}</div>`;
}

interface Status { library: boolean; catalog: boolean; review: { path: string; writable: boolean; error: string | null }; requests?: { path: string; exists: boolean } }

async function start(): Promise<void> {
  root!.innerHTML = '<div class="banner">Loading the audio catalogue…</div>';
  let status: Status;
  try {
    const res = await fetch('/__audio/status', { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    status = (await res.json()) as Status;
  } catch {
    banner('The audio endpoints are not running', '<p>This page reads the catalogue, the sound files and your review through the viewer\'s dev server. Start it with <code>npm run dev:viewer</code> (the launchd service <code>com.dev.threat-command-viewer</code> runs it on port 7100).</p>');
    return;
  }
  const res = await fetch(`/__audio/catalog${fixture ? '?fixture=1' : ''}`, { cache: 'no-store' });
  if (res.status === 404) {
    banner('No audio catalogue yet', `<p>The page reads <code>content/audio-library/catalog.json</code> (or <code>GEN_AUDIO_CATALOG</code>). It has not been generated yet.</p><p><a class="link" href="?fixture=1">Open the synthetic demo catalogue</a> to try the page.</p>`);
    return;
  }
  if (!res.ok) { banner('The catalogue could not be read', `<p>${esc(`${res.status} ${await res.text()}`)}</p>`); return; }
  let raw: unknown;
  try { raw = await res.json(); } catch (e) { banner('The catalogue is not valid JSON', `<p>${esc(String(e))}</p>`); return; }
  const { catalog, warnings } = normaliseCatalog(raw);
  const library = new Library(catalog);
  // what the audio agent asks solar.io to review; the page works without it
  try {
    const rr = await fetch(`/__audio/requests${fixture ? '?fixture=1' : ''}`, { cache: 'no-store' });
    if (rr.ok) warnings.push(...library.loadRequests(await rr.json()));
    else if (rr.status !== 404) warnings.push(`the review requests could not be read: ${rr.status} ${(await rr.text()).slice(0, 160)}`);
  } catch (e) { warnings.push(`the review requests could not be read: ${e instanceof Error ? e.message : String(e)}`); }
  if (!status.library) warnings.push('the sound library folder (GEN_AUDIO_LIBRARY) was not found, so nothing will play');

  const review = new ReviewStore(httpTransport());
  let readonly: string | null = status.review.writable ? null : status.review.error ?? 'the review file cannot be written';
  try { await review.load(); } catch (e) {
    readonly = `the review file could not be read: ${e instanceof Error ? e.message : String(e)}`;
  }
  if (fixture) document.title = 'Audio Library (demo catalogue)';
  const app = new AudioApp(root!, library, review, readonly, warnings);
  if (import.meta.env.DEV) (window as unknown as { __audio: AudioApp }).__audio = app;
}

start().catch((e) => banner('The Audio Library failed to start', `<p>${esc(e instanceof Error ? e.message : String(e))}</p>`));
