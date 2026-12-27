// The issue reporter's build-time settings (the upload endpoint, the app's public key and key ID, the signing key). Vite bakes them into the bundle as `__GEN_REPORT__`
// from GEN_REPORT_ENDPOINT, GEN_REPORT_PUBKEY, GEN_REPORT_KEY_ID and GEN_REPORT_HMAC, plus the optional GEN_REPORT_PRIVACY_URL (apps/game/vite.config.ts; scripts/report-settings.sh fills them on the dev host).
// A source build or a public clone has none of them: `__GEN_REPORT__` is then null, the shared reporter never contacts a server, it is unavailable
// (its shortcut does nothing, no dialog opens), and the game keeps every key. The signing key is a build secret: it is never in the repo, only in the bundle of a build that was given it.

export interface ReportSettings {
  endpoint: string;
  publicKey: string;
  keyId: number;
  signingKey: string;
  /** The privacy note the dialog links to (GEN_REPORT_PRIVACY_URL); no link without it. */
  privacyUrl?: string;
}

/** The app name the drop box knows this game by. */
export const REPORT_APP = 'threat_command';
/** What the player is shown in its place (the report dialog's heading). */
export const REPORT_DISPLAY_NAME = 'Threat Command';

declare const __GEN_REPORT__: ReportSettings | null | undefined;

/** The settings this build was given, or null for a build without them. */
export function reportSettings(): ReportSettings | null {
  return typeof __GEN_REPORT__ === 'undefined' ? null : __GEN_REPORT__;
}
