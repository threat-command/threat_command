# Component: rng (`docs/components/rng.md`)

**Owner:** WP-A · **Status:** ported · **Phase:** kernel (not a component)
**Zero Hour module:** `GameLogicRandomValue` (`Common/RandomValue.cpp`); not ported, replaced (decision D3) · **Plan:** `docs/plans/milestone-4.md` sections 3.2, 5.5

## What it does

The logic random stream: xoshiro128** (Blackman and Vigna, public domain) seeded through SplitMix32. 32-bit integer
operations only, so every engine produces the same numbers. Presentation uses its own `client` stream (owned by the app) so it
can never perturb the logic stream, as in EA.

## Configuration

`SimConfig.seed` (integer, taken modulo 2^32).

## State

Four `u32` words, hashed in order s0, s1, s2, s3.

## Behaviour

- **R1 Seeding.** `s = seed | 0`. Four times: `s += 0x9e3779b9`; `t = s ^ (s >>> 15)`; `t *= 0x85ebca6b`; `t ^= t >>> 13`;
  `t *= 0xc2b2ae35`; output `(t ^ (t >>> 16)) >>> 0`. The four outputs are the state words. If all are zero, `s0 = 1`.
- **R2 Next.** `result = rotl(s1 * 5, 7) * 9`; `t = s1 << 9`; `s2 ^= s0; s3 ^= s1; s1 ^= s2; s0 ^= s3; s2 ^= t; s3 = rotl(s3, 11)`.
  All products are 32-bit (`Math.imul`).
- **R3 `int(lo, hi)`** inclusive: rejection sampling, discarding the uneven tail of the 2^32 range so every residue is equally likely
  (no modulo bias). Ranges up to 2^32.
- **R4 `real(lo, hi)`**: `lo + next32 / 2^32 * (hi - lo)`, in `[lo, hi)`.
- **R5** `setState` refuses the all-zero state.

## Vectors

`packages/sim/tests/vectors/rng.json`: the first 20 outputs for seeds 0, 1 and 2^31, plus the published reference. The first eight outputs
per seed were derived independently in Python big-integer arithmetic (`tests/math/rng.test.ts`). The generator is checked against the
published xoshiro128** state [1, 2, 3, 4], whose first outputs are 11520, 0, 5927040, 70819200, 2031721883.

| Vector | Pins | Fails when |
|---|---|---|
| seeds 0, 1, 2^31 first 20 | R1, R2 | any constant, rotation or seeding step changes |
| reference state [1,2,3,4] | R2 against the published algorithm | the generator step differs |
| int is unbiased | R3 | modulo is used instead of rejection |

## Not covered

EA's generator is not reproduced (no bit-for-bit goal).
