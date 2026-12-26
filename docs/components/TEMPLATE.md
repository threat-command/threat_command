# Component: `<engine type name>` (`docs/components/<name>.md`)

One page per ported component. Written by the owner of the component, in the same commit as the code. A future
port (another language, another engine) must be able to implement the component from this page and its vectors
alone.

**Owner:** WP-? · **Status:** ported | partial (what is missing) · **Phase:** initial | physics | normal | final
**Zero Hour module:** `<ModuleName>` (`GeneralsMD/Code/GameEngine/Source/...:line`) · **Plan:** `docs/plans/milestone-4.md` section 6.x

## What it does

Two or three sentences: the behaviour in the player's terms, and what object property it owns.

## Configuration (`gen.rules/1` native fields)

| Field | Unit | Meaning |
|---|---|---|
| `field` | ticks / per tick / radians / fraction | what it controls |

Conversions from the INI happen in the importer and the content compiler, never here (`docs/formats/ruleset.md`).

## State

Every mutable field, with its initial value and whether it is hashed. `writeHash` writes all of it, in this order:

1. `field` (`u32` | `f64` | `bool`)

## Behaviour

Numbered, testable rules, in the order the code applies them. Name each rule so a test can cite it
("R3: reload starts after the last shot of a clip"). State the EA behaviour verified in source, with file and line;
mark anything unverified as **[unverified]** and say what the coder checked.

## Interactions

- Slots it fills or reads (`obj.slots.<name>`).
- Hooks it implements (`onCreate`, `onDamage`, `onDamageState`, `onDie`, `onVeterancy`).
- Model conditions and status bits it sets or clears.
- Events it emits.
- Other components it calls, through which interface.

## Vectors

`packages/sim/tests/vectors/<component>.json`: plain JSON a port can run. Each vector is
`{ "name", "setup", "steps", "expect" }` with numbers typed in by hand or computed independently (never recorded
from the sim). List what each vector pins and which mutation of the code makes it fail.

| Vector | Pins | Fails when |
|---|---|---|
| `name` | the rule or number | the mutation |

## Not covered

What is deliberately left to a later milestone, so the gap is stated instead of discovered.
