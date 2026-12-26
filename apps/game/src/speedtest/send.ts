// The speed test's results to the drop box, by the same sealed upload as the in-game reporter (report/reporter.ts), with no dialog: a `feature` report in the Performance category.
// Private builds only (`SERVER_INSTALL_ENABLED`): a public build uploads nothing the player did not choose to send, so there the results stay on screen.
import { buildBundle, IdbOutboxStore, Outbox, sealEnvelope, sendEnvelope, uploadConfig } from '@report-intake/reporter';
import type { ReporterConfig } from '@report-intake/reporter';
import { SERVER_INSTALL_ENABLED } from '@threat-command/client/data/serverInstall';
import { REPORT_CATEGORIES, sharedUploadSettings } from '../report/reporter';
import { REPORT_APP, reportSettings } from '../report/settings';
import { resultsText } from './plan';
import type { SpeedTestResults } from './plan';

export type Sent =
  | { kind: 'sent'; id: string }
  /** The box did not answer, or is limiting uploads: kept in the reporter's outbox, which a later page of the game sends. */
  | { kind: 'queued' }
  /** A build without upload settings, or a box that refused it: the player copies the text. */
  | { kind: 'failed' }
  /** A public build: nothing was uploaded or queued. */
  | { kind: 'off' };

/** The line under the results table: while sending (null), and once it is known how that went. */
export function statusText(sent: Sent | null): string {
  if (!SERVER_INSTALL_ENABLED) return 'These results have not been sent anywhere. Press "Copy results" if you want to share them.';
  if (sent === null) return 'Sending the results to us...';
  if (sent.kind === 'sent') return `Results sent to us (report ${sent.id}). Nothing else to do.`;
  if (sent.kind === 'queued') return 'The results could not be sent just now. Press "Copy results" and paste them to us (they are also kept, and sent the next time the game is opened, an hour or more from now).';
  return 'The results could not be sent. Press "Copy results" and paste them to us.';
}

export async function sendResults(results: SpeedTestResults, deps: NonNullable<Parameters<typeof sendEnvelope>[2]> & { outbox?: Outbox } = {}): Promise<Sent> {
  if (!SERVER_INSTALL_ENABLED) return { kind: 'off' };
  const b = typeof __GEN_BUILD__ === 'undefined' ? null : __GEN_BUILD__;
  const config: ReporterConfig = { app: REPORT_APP, appVersion: b?.id ?? 'unknown', commit: b?.gitSha ?? 'unknown', categories: REPORT_CATEGORIES, ...sharedUploadSettings(reportSettings()) };
  const upload = uploadConfig(config);
  if (upload === null) return { kind: 'failed' };
  const { zip } = buildBundle({
    config,
    submission: { kind: 'feature', category: 'performance', notes: resultsText(results), email: '', screenshot: null, annotated: null },
    context: { speedTest: results },
  });
  const envelope = await sealEnvelope(zip, upload.publicKey, upload.keyId);
  const r = await sendEnvelope(upload, envelope, deps);
  if (r.kind === 'sent') return { kind: 'sent', id: r.id };
  console.warn(`speed test results not sent: ${r.message}`);
  if (r.kind === 'rejected') return { kind: 'failed' };
  const outbox = deps.outbox ?? new Outbox(new IdbOutboxStore(undefined, `report-intake-outbox-${REPORT_APP}`));
  await outbox.enqueue(envelope, r.message, r.retryAfterSec);
  return { kind: 'queued' };
}
