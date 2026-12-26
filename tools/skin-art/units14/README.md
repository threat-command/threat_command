# The 13 unit models of 2026-12-22

The batch files behind the packs `u2050-argent-ext`, `u2050-fray-ext`, `u2050-kiln-ext` and `u2050-null-directive-ext` (`build_units.py`, whose header explains the fields). Eleven were made with Tripo H3.5 (`tripo_model`), the Cinder and the Decree are hand-built (`../handbuilt`).

- `argent.json`, `kiln.json`, `fray.json`, `null-directive.json`: how the models are built. `fray-game.json` and `null-directive-game.json`: the same with the changes made after seeing them in the game.
- `livery/`: the team-colour panels painted on the Batch and the Lien with `glb_livery.py`, after the build, once.
- `writ-pack-spec.json`: the Decree and the Writ in the shared Null Directive pack.

Paths are relative to the scratch folder the batches ran in (`work/`, `candidates/`), which is not in git: copy the files there to rebuild.
