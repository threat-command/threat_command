// Real-data smoke-test environment (plan section 7.4). Local only; never run in CI.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { noteInstallSkip, zhInstallDir } from '../../../../tests/realData';

/** Zero Hour install directory (read only): GEN_ZH_DATA, else the install named in ~/.config/threat-command/zh-install when that exists. */
export const ZH: string | undefined = zhInstallDir();
/** Base Generals directory; defaults to <ZH>/ZH_Generals. */
export const BASE: string | undefined = process.env.GEN_GENERALS_DATA ?? (ZH && join(ZH, 'ZH_Generals'));
/** True when the run must fail rather than skip if the data is missing (`npm run test:real`). */
export const REAL_REQUIRED: boolean = process.env.GEN_REAL_REQUIRED === '1';

/** `describe` when the install is there; else a skipped `describe` that says so on stderr (`[real-data] SKIPPED <name>`). GEN_REAL_REQUIRED=1 makes `defineRealGuard` fail the file instead. */
export const describeReal = (name: string, fn: () => void): void => {
  if (ZH) { describe(name, fn); return; }
  noteInstallSkip(name);
  describe.skip(name, fn);
};

/**
 * Call once at the top of every real-data test file. When GEN_REAL_REQUIRED=1 this fails
 * if GEN_ZH_DATA is unset, so a mis-set env var cannot make the suite pass by skipping.
 */
export function defineRealGuard(): void {
  describe('real-data guard', () => {
    it('GEN_ZH_DATA is set when GEN_REAL_REQUIRED=1', () => {
      if (REAL_REQUIRED) expect(ZH, 'GEN_ZH_DATA must be set when GEN_REAL_REQUIRED=1').toBeTruthy();
    });
  });
}
