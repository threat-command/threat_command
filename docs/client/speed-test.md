# Speed test link

`<game address>/?speedtest` measures a machine in an ordinary browser: one Start button (the game loads after the click, full screen), about three minutes, a results screen. On a first visit it also waits for the art download to finish before it times anything (and says so in the results if the download stalls). It is not in any menu, and normal pages never load `speedtest/run.ts`.

- **Match:** `speedtest/plan.ts` `SPEEDTEST_QUERY` (2050, map seed 7 size M, computer players, quality pinned `full`, governor off, 3D view fixed 1920 wide; `?speedtest&res=native` draws it at the screen's own pixels instead). Cases: tick 1500 frozen, tick 18000 frozen, then running.
- **Speed:** frames drawn back to back with two allowed in flight (a WebGL fence), so the display's refresh does not round them. This is the figure to compare between machines.
- **As shown:** `requestAnimationFrame` intervals, held to the refresh.
- **Results:** in a public build nothing is uploaded or queued; the screen says they were not sent. In a private build, sent as a sealed `feature` / Performance report (the reporter's upload, so only builds with its settings send), read with the `reports` CLI: the notes are the text, `context.json` the figures. A box that does not answer or limits uploads (5 an hour per address) leaves it in the reporter's outbox. Copy button either way. `?speedtest=check` marks a developer's own run.
- **Keeps out of the player's way:** no autosave, the remembered game is not changed, mouse and keys do not reach the game while it runs.
