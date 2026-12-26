# Component: `ai.wander` (`docs/components/wander.md`)

**Owner:** WP-C · **Status:** ported · **Phase:** normal (processes `held`)
**Zero Hour module:** `WanderAIUpdate` (`WanderAIUpdate.cpp:53-69`)

The ordinary AI (`ai/basic.ts`) with one addition: whenever it is idle it moves to its position plus a random 5..50 on each axis (`rng.int(5, 50)`, two draws). It never sleeps. Used by scenery and the Dragon's fire wall pieces. Config: the AI common fields. Live content: `restart`. Vector: `tests/ai/wander.test.ts`.
