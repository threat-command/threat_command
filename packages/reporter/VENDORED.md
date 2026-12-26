# Vendored: the shared report package

`src/` is a copy of `reporter/src` from the report-intake project (the in-app bug and feature report intake: sealed upload to a drop box, pulled and triaged on the dev host). It is vendored so a public clone of this repo builds without that project, which is private.

- Do not edit `src/` here. Change it in report-intake and run `scripts/sync-reporter.sh` (`REPORT_INTAKE_DIR` names the report-intake checkout; the default is `../report-intake`). The script copies `reporter/src/*.ts` and records the upstream commit in `UPSTREAM`.
- Only `src/` and the one runtime dependency (`libsodium-wrappers`) come over. The package's own tests run in report-intake.
- `src/` is verbatim upstream, including the `onClose` and `onSent` config hooks and `handleKey` (the game keeps keys from the page behind the dialog and hands them in). A reporter without upload settings is unavailable (`canUpload` false, `open()` resolves to null, the shortcut does nothing); there is no copy-text or GitHub fallback.
- What the game passes it, and the build settings: `apps/game/src/report/`, `docs/formats/report.md`.
