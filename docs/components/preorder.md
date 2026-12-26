# Component: `onCreate.preorder` (`docs/components/preorder.md`)

**Owner:** WP-C · **Status:** ported · **Phase:** normal
**Zero Hour module:** `PreorderCreate` (`PreorderCreate.cpp:64-74`)

When the object is finished it sets the `preOrder` model condition if its player pre-ordered the game (EA `Player::didPlayerPreorder`) and clears it otherwise: the pre-order poster art. Presentation only. The sim has no install registry to read the flag from, so a player's `preorder` flag defaults to false; `setPreorder(world, player, on)` (`onCreate/preorder.ts`) is how a host turns it on. No config (`{}`). Vector: `tests/onCreate/preorder.test.ts`.
