# Component: dmath (`docs/components/dmath.md`)

**Owner:** WP-A · **Status:** ported · **Phase:** kernel (library)
**Zero Hour module:** none (EA uses the C runtime's libm, which differs between builds) · **Plan:** `docs/plans/milestone-4.md` section 5.5

## What it does

`sin`, `cos`, `tan`, `atan`, `atan2`, `asin`, `acos`, `exp`, `log`, `pow` and `hypot` built only from `+ - * /`, `Math.sqrt`,
`Math.floor` and `Math.abs`, which IEEE 754 requires to be exactly rounded. `Math.sin` and the other transcendentals may differ in
the last bits between engines, which would desynchronise Node and a browser worker; these cannot. Everything in `@threat-command/sim/src` uses
this module; the purity tests forbid the `Math` versions.

## Method

- **sin, cos, tan:** Cody-Waite reduction by pi/2 (`pi/2 = HP1 + HP2 + 6.123233995736766e-17`, with `HP1` a 26-bit Veltkamp split
  so `n * HP1` is exact for |n| < 2^26), then Taylor polynomials to degree 19 with coefficients generated at load by division.
  Quadrant from `n mod 4`. Inputs beyond 1e6 are first reduced by 2 pi (deterministic, less accurate).
- **atan:** reduce to |x| <= 1 by `pi/2 - atan(1/x)`, halve the angle twice (`atan x = 2 atan(x / (1 + sqrt(1 + x^2)))`), 14-term series.
  **atan2** picks the quadrant (signed zero respected). **asin/acos** are `atan2` of `x` and `sqrt((1-x)(1+x))`.
- **exp:** `x = k ln2 + r` with a split ln 2, 20-term Taylor for `r`, scale by exact powers of two (domain |x| <= 700).
- **log:** exact scaling to [sqrt(1/2), sqrt 2], `2 atanh((m-1)/(m+1))` series (14 terms), plus `e ln 2` split.
- **pow:** integer exponents by exact repeated squaring (`pow(2, 10) === 1024`); otherwise `exp(y log x)` for x > 0.

## Accuracy

Target 1e-12 against `Math.*`; measured about 1e-16 (absolute for sin, cos, atan2, asin, acos, log; relative for tan, exp, pow).
Tested over 10^5 random inputs per function plus 2 x 10^4 inputs up to 1e6.

## Vectors

`packages/sim/tests/vectors/dmath.json`: 51 inputs with the output's exact IEEE-754 bits (big-endian hex). A port in any language
that uses the same operations in the same order reproduces them bit for bit. `tests/math/dmath.test.ts` also checks each pinned
output against `Math.*` so a wrong pin cannot hide a wrong implementation.

| Vector | Pins | Fails when |
|---|---|---|
| 51 pinned outputs | exact bits of every function | any coefficient, constant or operation order changes |
| accuracy over 10^5 samples | <= 1e-12 vs Math | a polynomial term is dropped or a constant is wrong |
| known values (pow 2 10, atan2 axes, edge cases) | special cases | quadrant, sign or zero handling changes |

## Not covered

Inputs beyond 1e6 for sin/cos keep full determinism but lose accuracy. No `sinh`/`cosh`/`cbrt` (not used).
