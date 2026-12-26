# Component: `container.internetHack` (`docs/components/internet-hack.md`)

**Owner:** WP-C · **Status:** ported · **Phase:** normal
**Zero Hour module:** `InternetHackContain` (`InternetHackContain.cpp:85-91`, a `TransportContain`)

The Internet Center: a transport container (`contain/open.ts`, mode `transport`; the type is `container.internetHack`) whose riders start hacking the internet on the way in. The start is on the rider's side: `ai.hackInternet`'s `onContained` looks for a container of this type. `restartHackers` and the body's un-subdue hook restart the riders when a subdued center is free again (ActiveBody.cpp:1295). `goAggressiveOnExit` is a mood of the skirmish AI. Config: the transport config plus `healthRegenPercentPerSec`, `goAggressiveOnExit`. Live content: `restart`. Vectors: `tests/ai/hackInternet.test.ts` ("container.internetHack": the fast delay, the subdued restart).
