# Component: `specialPowerConstruct` (`docs/components/special-power-construct.md`)

**Code:** `packages/sim/src/power/construct.ts` (REAL up to the power slot's `initiate`) · **Zero Hour:** `GUI_COMMAND_SPECIAL_POWER_CONSTRUCT`, `MSG_DO_SPECIAL_POWER_AT_LOCATION` · **Tests:** `tests/power/construct.test.ts`

The Sneak Attack button names a special power AND an object. The command carries a position and yaw; the handler:

1. finds the button in the source's command set (the shortcut variant in the faction's shortcut set; an AI controller may act through a bare button);
2. takes the same verdict as the button (`buttonStatus`: science, source finished and enabled, power ready);
3. checks the site for the button's object with the build assistant (`terrain`, `clearPath`, `noOverlap`, `shroud`); a failure is `illegalLocation`;
4. calls `slot.initiate({pos, yaw})`; the power module (`power.spawn` with `createAtLocation`, WP-A) creates the object.

A button missing from the set is `notInCommandSet`.
