// Vite side of the issue reporter's build-time settings (src/report/settings.ts): read from the environment when the bundle is built. Node only.
import type { ReportSettings } from './src/report/settings.ts';

/** The settings from the environment: all four upload settings or none (a half-set build uploads nothing and carries no key), and the privacy note's link when set. Node only. */
export function reportSettingsFromEnv(env: Record<string, string | undefined>): ReportSettings | null {
  const endpoint = env.GEN_REPORT_ENDPOINT?.trim();
  const publicKey = env.GEN_REPORT_PUBKEY?.trim();
  const keyId = Number(env.GEN_REPORT_KEY_ID?.trim());
  const signingKey = env.GEN_REPORT_HMAC?.trim();
  if (!endpoint || !publicKey || !signingKey || !Number.isInteger(keyId) || keyId < 1 || keyId > 255) return null;
  if (!/^[0-9a-fA-F]{64}$/.test(signingKey)) return null;
  const privacyUrl = env.GEN_REPORT_PRIVACY_URL?.trim();
  return { endpoint, publicKey, keyId, signingKey, ...(privacyUrl ? { privacyUrl } : {}) };
}
